"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { peekTabOnce } from "@/lib/peek-tab-client";
import {
  sameQuestion,
  sessionQuestion,
  type SessionChoice,
  type SessionQuestion,
} from "@/lib/session-question";

type Look = { state: "reading" | "sending" } | { state: "shown"; note?: string };

/**
 * The question on a session's own screen, answered from the Inbox (R56). The
 * screen is read when the line is opened and again just before the answer is
 * typed: a question that changed in between is shown, not answered.
 */
export function SessionAnswer({
  session,
  onDone,
}: {
  session: { tab: string; channel: string };
  onDone: () => void;
}) {
  const [asked, setAsked] = useState<SessionQuestion | null>(null);
  const [look, setLook] = useState<Look>({ state: "reading" });
  const mounted = useRef(true);
  const { tab } = session;
  const channel = session.channel === "local" ? "local" : "cloud";

  const read = useCallback(async () => {
    const screen = await peekTabOnce(tab, () => mounted.current, channel);
    return screen === null ? null : sessionQuestion(screen);
  }, [tab, channel]);

  useEffect(() => {
    mounted.current = true;
    read()
      .then((q) => {
        if (!mounted.current) return;
        setAsked(q);
        setLook({
          state: "shown",
          note: q ? undefined : "Its screen shows no list of answers. Open the terminal to answer.",
        });
      })
      .catch((e: unknown) => {
        if (mounted.current)
          setLook({ state: "shown", note: e instanceof Error ? e.message : "Could not be read." });
      });
    return () => {
      mounted.current = false;
    };
  }, [read]);

  async function answer(choice: SessionChoice) {
    setLook({ state: "sending" });
    try {
      const now = await read();
      if (!mounted.current) return;
      if (!sameQuestion(now, asked)) {
        setAsked(now);
        setLook({
          state: "shown",
          note: now ? "The question changed. This is the new one." : "It was already answered.",
        });
        if (!now) onDone();
        return;
      }
      const res = await postJson("/api/control/tab-inject-raw", {
        kind: "key",
        tab,
        channel,
        data: choice.keys,
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(body.error ?? "The answer was not sent.");
      }
      const after = await read();
      if (!mounted.current) return;
      const still = sameQuestion(after, asked);
      setAsked(after);
      setLook({
        state: "shown",
        note: still
          ? "The session still shows the question. Open the terminal to answer."
          : after
            ? "Answered. It asks something else now."
            : "Answered. The session goes on.",
      });
      if (!after) onDone();
    } catch (e) {
      if (mounted.current)
        setLook({ state: "shown", note: e instanceof Error ? e.message : "It was not sent." });
    }
  }

  const busy = look.state !== "shown";
  return (
    <div className="ui-dpanel-part" data-testid="session-answer">
      <h3 className="ui-dpanel-label">What it asks</h3>
      {asked && <p className="ui-dpanel-text">{asked.lines.join("\n")}</p>}
      {busy && (
        <p className="ui-dlist-note" role="status">
          <Loader2 className="ui-spinner" aria-hidden="true" />
          {look.state === "reading" ? "Reading its screen…" : "Sending your answer…"}
        </p>
      )}
      {look.state === "shown" && look.note && <p role="status">{look.note}</p>}
      {asked && (
        <div className="flex flex-col gap-2 pt-3">
          {asked.choices.map((choice) => (
            <button
              key={choice.label}
              type="button"
              className="ui-btn-secondary min-h-11 text-left"
              disabled={busy}
              onClick={() => void answer(choice)}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
