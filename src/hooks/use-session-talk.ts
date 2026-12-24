"use client";

import { useCallback, useEffect, useRef } from "react";
import { getJson, postJson } from "@/lib/api/fetch";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionNow } from "@/lib/session-now";
import {
  answerSessionQuestion,
  readSessionQuestion,
  type SessionAnswerResult,
} from "@/lib/session-answer-client";
import type { SessionQuestion } from "@/lib/session-question";
import type { SessionTranscriptItem } from "@/lib/session-transcript";
import { excerptForSpeech } from "@/lib/voice/briefing";
import type { VoiceCommand } from "@/lib/voice/commands";
import { questionAloud, sessionMoved, spokenChoice, type Heard } from "@/lib/voice/session-talk";

const LOOK_EVERY_MS = 6_000;

/** The session a conversation by ear is with. */
export type TalkTarget = { tab: string; channel: "cloud" | "local"; name: string };

const AFTER: Record<SessionAnswerResult["outcome"], string> = {
  changed: "The question changed before I could answer.",
  gone: "It was already answered.",
  still: "It still shows the question. That one needs the terminal.",
  next: "Answered. It asks something else now.",
  answered: "Answered. It goes on.",
};

const hearing = (s: SessionIndexRow): Heard => ({ state: s.state, ...sessionNow(s) });

/**
 * One session by ear (R60): what is said goes to it, its questions are read
 * out and answered, and its progress is told in a sentence. Every action is
 * the one the screen uses.
 */
export function useSessionTalk({
  target,
  on,
  importantOnly,
  say,
}: {
  target: TalkTarget | null;
  on: boolean;
  importantOnly: boolean;
  say: (text: string) => void;
}) {
  const heardRef = useRef<Heard | null>(null);
  const askedRef = useRef<SessionQuestion | null>(null);
  const sayRef = useRef(say);
  const importantRef = useRef(importantOnly);
  useEffect(() => {
    sayRef.current = say;
    importantRef.current = importantOnly;
  }, [say, importantOnly]);

  const look = useCallback(async (): Promise<Heard | null> => {
    if (!target) return null;
    const { sessions } = await getJson<{ sessions: SessionIndexRow[] }>(
      "/api/control/session-index?live=1&limit=200",
    );
    const found = sessions.find(
      (s) => s.machine === target.channel && s.tab?.toLowerCase() === target.tab.toLowerCase(),
    );
    return found ? hearing(found) : null;
  }, [target]);

  /** Read what its screen asks; null when it shows no list of answers. */
  const ask = useCallback(async (): Promise<string | null> => {
    if (!target) return null;
    askedRef.current = await readSessionQuestion(target.tab, target.channel).catch(() => null);
    return askedRef.current ? questionAloud(askedRef.current) : null;
  }, [target]);

  useEffect(() => {
    heardRef.current = null;
    askedRef.current = null;
    if (!on || !target) return;
    let stopped = false;
    let timer: number | undefined;
    const again = async () => {
      try {
        const next = await look();
        if (stopped) return;
        const moved = sessionMoved(heardRef.current, next, importantRef.current);
        const asksNow = next?.state === "waiting" && heardRef.current?.state !== "waiting";
        heardRef.current = next;
        if (!asksNow) {
          if (next?.state !== "waiting") askedRef.current = null;
          if (moved) sayRef.current(moved);
        } else {
          const question = await ask();
          if (stopped) return;
          const words = question ?? moved;
          if (words) sayRef.current(words);
        }
      } catch {
        // The page itself says when the line is gone.
      }
      if (!stopped) timer = window.setTimeout(() => void again(), LOOK_EVERY_MS);
    };
    void again();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [on, target, look, ask]);

  /** What to say back to a sentence; null when it is not about this session. */
  const hear = useCallback(
    async (text: string, cmd: VoiceCommand): Promise<string | null> => {
      if (!target) return null;
      // A question on its screen is answered before anything else is typed.
      const asked = askedRef.current;
      if (asked) {
        const choice = spokenChoice(text, asked.choices);
        if (choice) {
          const result = await answerSessionQuestion(target.tab, target.channel, asked, choice);
          askedRef.current = result?.question ?? null;
          const said = result ? AFTER[result.outcome] : AFTER.gone;
          const next = askedRef.current ? ` ${questionAloud(askedRef.current)}` : "";
          return `${excerptForSpeech(choice.label, 80)}: ${said}${next}`;
        }
      }
      if (cmd.kind === "status" || cmd.kind === "waiting") {
        const now = await look();
        if (!now) return `${target.name} is not running now.`;
        const question = now.state === "waiting" ? await ask() : null;
        return question ?? [now.now, now.needs ?? "Nothing needs you."].join(" ");
      }
      if (cmd.kind === "details") return lastAnswer(target);
      if (cmd.kind === "approve" || cmd.kind === "reject")
        return (await ask()) ?? `${target.name} is not asking anything.`;
      if (cmd.kind !== "ask") return null;
      if (asked) return `I did not send that. ${questionAloud(asked)}`;
      const res = await postJson("/api/control/tab-inject", {
        tab: target.tab,
        channel: target.channel,
        prompt: text.slice(0, 4000),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      return res.ok
        ? `Sent to ${target.name}: ${excerptForSpeech(text, 160)}.`
        : `${target.name} did not take it. ${excerptForSpeech(body.error, 160)}`.trim();
    },
    [target, look, ask],
  );

  return { hear };
}

async function lastAnswer(target: TalkTarget): Promise<string> {
  const id = encodeURIComponent(`${target.channel}:${target.tab}`);
  const { items } = await getJson<{ items?: SessionTranscriptItem[] }>(
    `/api/control/session-index/${id}/transcript?last=20`,
  ).catch(() => ({ items: undefined }));
  const last = items?.filter((i) => i.role === "assistant" && i.text.trim()).at(-1);
  return last
    ? excerptForSpeech(last.text, 900)
    : `I cannot read the last answer of ${target.name} now.`;
}
