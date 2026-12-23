"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { postJson } from "@/lib/api/fetch";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { HOME_TAB, isHomeTab, type HomeMux } from "@/lib/home-terminal";
import {
  terminalWaitPhase,
  WAIT_GIVE_UP_MS,
  WAIT_OPEN_UNLISTED_MS,
  WAIT_REQUEST_TIMEOUT_MS,
  type TerminalWaitPhase,
} from "@/lib/terminal-wait";
import { noteStartedSession, useStartedSession } from "./started-session";

export type HomeTerminalState =
  /** Not asked for (a project was named, or the builder is not there). */
  | { state: "off" }
  | { state: "opening"; startedAt: number }
  | {
      state: "open";
      mux: HomeMux;
      attach: string | null;
      sealed?: boolean;
      startedAt: number;
      openedAt: number;
    }
  /** This account has no home terminal on this machine: show its sessions. */
  | { state: "refused" }
  | { state: "failed"; error: string; kind: "no-answer" | "error"; startedAt: number };

const POLL_MS = 1200;

/** A request that cannot hang: no answer in time counts as no answer. */
const timed = (): RequestInit => ({ signal: AbortSignal.timeout(WAIT_REQUEST_TIMEOUT_MS) });

/**
 * Ask a machine's builder for its home terminal (lib/home-terminal) and say
 * how that went. Asked once per machine each time the page is shown; the
 * builder answers "already open" when it is, so asking again costs nothing.
 */
export function useHomeTerminal(
  channel: BuilderChannel,
  wanted: boolean,
): HomeTerminalState & { retry: () => void } {
  const [byChannel, setByChannel] = useState<Partial<Record<BuilderChannel, HomeTerminalState>>>(
    {},
  );
  const asked = useRef(new Set<BuilderChannel>());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const askedSet = asked.current;
    if (!wanted || askedSet.has(channel)) return;
    askedSet.add(channel);
    let gone = false;
    let settled = false;
    const set = (next: HomeTerminalState) => {
      if (gone) return;
      if (next.state !== "opening") settled = true;
      setByChannel((all) => ({ ...all, [channel]: next }));
    };
    const startedAt = Date.now();
    set({ state: "opening", startedAt });
    const fail = (kind: "no-answer" | "error", error: string) =>
      set({ state: "failed", kind, error, startedAt });
    void (async () => {
      const until = startedAt + WAIT_GIVE_UP_MS;
      try {
        let res: Response | null = null;
        let body: { commandId?: string; error?: string; code?: string } = {};
        // Presence can lag a live runner by a heartbeat. Wait briefly instead
        // of telling the person the builder is offline.
        for (let i = 0; i < 6 && !gone; i++) {
          res = await postJson("/api/terminal/home", { channel }, timed());
          body = (await res.json().catch(() => ({}))) as typeof body;
          if (res.status !== 409 || body.code !== "offline") break;
          await new Promise((r) => setTimeout(r, 1500));
        }
        if (!res) return fail("no-answer", "The builder did not answer.");
        if (res.status === 403) return set({ state: "refused" });
        if (!res.ok || !body.commandId) {
          return fail("error", body.error ?? "The terminal did not open.");
        }
        while (!gone && Date.now() < until) {
          await new Promise((r) => setTimeout(r, POLL_MS));
          const poll = await fetch(`/api/terminal/home?command=${body.commandId}`, {
            cache: "no-store",
            ...timed(),
          }).catch(() => null);
          if (!poll) continue; // one slow poll is not the end; the deadline is
          const answer = (await poll.json().catch(() => ({}))) as {
            state?: string;
            mux?: HomeMux;
            attach?: string | null;
            sealed?: boolean;
            error?: string;
          };
          if (answer.state === "open") {
            return set({
              state: "open",
              mux: answer.mux ?? "none",
              attach: answer.attach ?? null,
              ...(answer.sealed === true ? { sealed: true } : {}),
              startedAt,
              openedAt: Date.now(),
            });
          }
          if (answer.state === "failed") {
            return fail("error", answer.error ?? "The terminal did not open.");
          }
        }
        if (!gone) fail("no-answer", "The builder did not answer.");
      } catch (err) {
        const timedOut = err instanceof DOMException && err.name === "TimeoutError";
        fail(
          timedOut ? "no-answer" : "error",
          timedOut
            ? "The builder did not answer."
            : "The terminal did not open. Check your connection.",
        );
      }
    })();
    return () => {
      gone = true;
      // Left before an answer (a re-render that changed `wanted`, or React's
      // own second run in development): ask again next time. Kept in `asked`,
      // nothing was left polling and nothing would ask again.
      if (!settled) askedSet.delete(channel);
    };
  }, [channel, wanted, attempt]);

  const retry = useCallback(() => {
    asked.current.delete(channel);
    setAttempt((n) => n + 1);
  }, [channel]);

  // Before the effect runs there is no entry yet: it is opening from now.
  const [mountedAt] = useState(() => Date.now());
  const current: HomeTerminalState = wanted
    ? (byChannel[channel] ?? { state: "opening", startedAt: mountedAt })
    : { state: "off" };
  return { ...current, retry };
}

/**
 * The home terminal as the page's front: asked for when no project was named,
 * selected once the builder has it open, and until then nothing else is put
 * in its place (a person's own choice of tab always wins).
 */
export function useHomeFront(
  channel: BuilderChannel,
  wanted: boolean,
  tabs: readonly string[],
  userSelection: string | null,
) {
  // "Show my sessions" on a home terminal that did not open: stop asking for
  // it on this machine, so the page shows the sessions instead of waiting.
  const [skipped, setSkipped] = useState<Partial<Record<BuilderChannel, true>>>({});
  const skipHome = useCallback(() => setSkipped((all) => ({ ...all, [channel]: true })), [channel]);
  // Someone started a session here: home does not come back in its place
  // (./started-session). Opening the page again starts over.
  const started = useStartedSession();
  useEffect(() => () => noteStartedSession(null), []);
  const wantedNow = wanted && !skipped[channel] && started === null;
  const home = useHomeTerminal(channel, wantedNow);
  const homeOpen = tabs.some((t) => isHomeTab(t));
  const homeTab = wantedNow && homeOpen ? HOME_TAB : null;
  const asking =
    wantedNow &&
    !userSelection &&
    !homeOpen &&
    (home.state === "opening" || home.state === "open" || home.state === "failed");
  // A clock only while something is being waited for, so "slow" and
  // "no screen" arrive on time without anything else re-rendering.
  const now = useNow(asking && home.state !== "failed" ? 1000 : null);
  // "Open" said and the tab never came: a Loki Desktop older than the home
  // terminal (0.8.71 on the owner's laptop, 7 Dec 2026) answers ok and opens
  // nothing under that name. Sessions already open on this computer are then
  // shown instead, never hidden behind it; with none, the wait says so.
  const neverCame = home.state === "open" && now - home.openedAt >= WAIT_OPEN_UNLISTED_MS;
  const giveWay = tabs.length > 0 && (neverCame || home.state === "failed");
  const homePending = asking && !giveWay;
  const phase: TerminalWaitPhase | null = !homePending
    ? null
    : home.state === "failed"
      ? home.kind === "no-answer"
        ? "no-answer"
        : "error"
      : terminalWaitPhase({
          elapsedMs: now - ("startedAt" in home ? home.startedAt : now),
          answer: home.state === "open" ? "open" : "none",
          openForMs: home.state === "open" ? now - home.openedAt : undefined,
          listed: homeOpen,
        });
  return { home, homeTab, homePending, phase, skipHome };
}

/** Date.now(), refreshed every `everyMs` while it is a number. */
function useNow(everyMs: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (everyMs === null) return;
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}
