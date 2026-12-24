"use client";

import { statusWords } from "@/lib/api/fetch";
import { NEXT_ROUND_STEP, toolStepWords } from "@/lib/loki/step-words";
import { useCallback, useRef, useState } from "react";
import { extractReplies } from "@bitbaum/chatkit";
import type { Thinking, ThinkingStep } from "@bitbaum/chatkit/react";
import { readEventStream } from "@bitbaum/ai-kit/sse";
import {
  LOKI_STATUS_COPY,
  type LokiStatusLabel,
  type LokiStreamEvent,
  type WireMessage,
} from "@/lib/loki/stream";
import { applyNote, applyToolStep, type WorkStep } from "@/lib/loki/work";

/** One tool the turn ran, as the operator sees it happen. */
export type LiveTool = {
  name: string;
  phase: "start" | "end" | "fail";
  /** Records it returned. Only meaningful once `phase` is "end". */
  facts?: number;
};

/**
 * Everything known about the turn currently running. Null when nothing is.
 *
 * `preview` is explicitly NOT the answer — it is the answer being written. The
 * persisted message replaces it the moment it arrives (see lib/loki/stream.ts).
 */
export type LiveTurn = {
  preview: string;
  tools: LiveTool[];
  /** The turn's work in order — notes said while gathering and tools run —
   *  the same list the server persists (lib/loki/work.ts), so the thread
   *  reads identically live and reopened. */
  work: WorkStep[];
  status: LokiStatusLabel | null;
  round: number;
  /** What the turn has been doing, one line each in order — every status it
   *  named and every further model round — for chatkit's "Thinking" row,
   *  open while the turn runs. `status` stays the newest of them. */
  steps: ThinkingStep[];
  /** When the turn was sent (ms epoch), for the elapsed counter. */
  startedAt: number;
};

const EMPTY: LiveTurn = {
  preview: "",
  tools: [],
  work: [],
  status: null,
  round: 0,
  steps: [],
  startedAt: 0,
};

/** Append a step unless it repeats the last one — a status the server names
 *  twice in a row is one thing happening, not two. */
function appendStep(steps: ThinkingStep[], label: string): ThinkingStep[] {
  return steps.at(-1)?.label === label ? steps : [...steps, { label }];
}

export type UseLokiStream = {
  /** The turn in flight, or null. */
  live: LiveTurn | null;
  sending: boolean;
  error: string | null;
  /** True when the operator stopped the last turn themselves. */
  stopped: boolean;
  /** Resolves true when a persisted turn landed; false on error or stop. */
  send: (url: string, body: unknown) => Promise<boolean>;
  stop: () => void;
  clearError: () => void;
};

/**
 * Run one Loki turn and report it as it happens.
 *
 * ── Stopping ─────────────────────────────────────────────────────────────────
 * Aborting discards the preview rather than keeping it. That is not timidity:
 * this server persists a turn only when it COMPLETES, so a kept preview would
 * be text the database does not contain — it would survive on screen until the
 * next reload and then silently vanish. The UI says "stopped, nothing saved",
 * which is what actually happened.
 */
export function useLokiStream({
  onMessage,
}: {
  /** The persisted turn. This is the record; the preview was never it. */
  /** The persisted turn. This is the record; the preview was never it.
   *  `thinking` is what this session watched it do — how long, and the
   *  steps — for the "Thought for 42s ›" row on the finished answer. It is
   *  not stored: a reopened thread shows the work trail alone. */
  onMessage: (message: WireMessage, thinking: Thinking) => void;
}): UseLokiStream {
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const stop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const clearError = useCallback(() => setError(null), []);

  const send = useCallback(
    async (url: string, body: unknown) => {
      const controller = new AbortController();
      abortRef.current = controller;
      setSending(true);
      setStopped(false);
      setError(null);
      const startedAt = Date.now();
      setLive({ ...EMPTY, startedAt });

      // Accumulated outside React state: deltas arrive far faster than renders,
      // and reading the previous value out of a setState callback for every
      // token makes the reducer the hot path. The steps are kept here too so
      // the finished message can carry them without a round trip through state.
      let preview = "";
      let steps: ThinkingStep[] = [];

      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        if (!res.ok) {
          const data = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error ?? `That was not sent. ${statusWords(res.status)}`);
        }
        if (!res.body) throw new Error("Message failed — no response body.");

        let landed = false;
        await readEventStream<LokiStreamEvent>(res.body, (event) => {
          switch (event.type) {
            case "delta":
              preview += event.text;
              // The answer may end in a suggested-replies block. It is taken
              // out here, once, for every surface that shows the preview —
              // including while it is still half-written — so nobody watches
              // raw JSON appear under an answer. The persisted turn carries
              // the replies separately (meta.replies).
              setLive((prev) => ({
                ...(prev ?? EMPTY),
                preview: extractReplies(preview).text,
                status: null,
              }));
              break;
            case "reset":
              preview = "";
              setLive((prev) => ({ ...(prev ?? EMPTY), preview }));
              break;
            case "note":
              // The prose of a gathering round moves from the preview into the
              // trail, where it stays — the `reset` that follows clears only
              // the preview.
              setLive((prev) => {
                const base = prev ?? EMPTY;
                return { ...base, work: applyNote(base.work, event.text) };
              });
              break;
            case "round":
              // The first round is the turn itself; a further one is a step.
              // In plain words, not "Round 2" (redesign PRD 6.2.1).
              if (event.round > 1) steps = appendStep(steps, NEXT_ROUND_STEP);
              setLive((prev) => ({ ...(prev ?? EMPTY), round: event.round, steps }));
              break;
            case "tool":
              // A tool that starts is a step, in plain words: the list the
              // status line opens to names what was looked at, in order.
              if (event.phase === "start") steps = appendStep(steps, toolStepWords(event.name));
              setLive((prev) => {
                const base = prev ?? EMPTY;
                // Merge on name so a tool moves running → done in place rather
                // than appearing twice.
                const idx = base.tools.findIndex(
                  (t) => t.name === event.name && t.phase === "start",
                );
                const next: LiveTool = { name: event.name, phase: event.phase, facts: event.facts };
                const tools =
                  event.phase === "start"
                    ? [...base.tools, next]
                    : idx === -1
                      ? [...base.tools, next]
                      : base.tools.map((t, i) => (i === idx ? next : t));
                return {
                  ...base,
                  tools,
                  steps,
                  work: applyToolStep(base.work, {
                    kind: "tool",
                    name: event.name,
                    phase: event.phase,
                    facts: event.facts,
                    detail: event.detail,
                  }),
                };
              });
              break;
            case "status":
              steps = appendStep(steps, LOKI_STATUS_COPY[event.label]);
              setLive((prev) => ({ ...(prev ?? EMPTY), status: event.label, steps }));
              break;
            case "message":
              landed = true;
              onMessage(event.message, { durationMs: Date.now() - startedAt, steps });
              setLive(null);
              break;
            case "error":
              // Thrown, not returned — it must escape readEventStream and land
              // in the catch below, or a failed turn would read as a finished
              // one with an empty answer.
              throw new Error(event.error);
          }
        });

        // The stream ended without delivering a turn. Silence is not an answer:
        // say so rather than leaving a spinner that never resolves.
        if (!landed) throw new Error("Loki stopped responding before finishing this turn.");
        return true;
      } catch (e) {
        if (controller.signal.aborted) setStopped(true);
        else setError(e instanceof Error ? e.message : "Message failed.");
        setLive(null);
        return false;
      } finally {
        setSending(false);
        abortRef.current = null;
      }
    },
    [onMessage],
  );

  return { live, sending, error, stopped, send, stop, clearError };
}
