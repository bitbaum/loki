"use client";

import { postJson } from "@/lib/api/fetch";
import { peekTabOnce } from "@/lib/peek-tab-client";
import {
  sameQuestion,
  sessionQuestion,
  type SessionChoice,
  type SessionQuestion,
} from "@/lib/session-question";

/**
 * Answering the question on a session's own screen (R56), from a button in the
 * Inbox or by voice (R60). The screen is read again just before the answer is
 * typed: a question that changed in between is handed back, not answered.
 */
export type SessionAnswerResult = {
  outcome: "changed" | "gone" | "still" | "next" | "answered";
  /** What it asks now. */
  question: SessionQuestion | null;
};

export async function readSessionQuestion(
  tab: string,
  channel: "cloud" | "local",
  stillWanted?: () => boolean,
): Promise<SessionQuestion | null> {
  const screen = await peekTabOnce(tab, stillWanted, channel);
  return screen === null ? null : sessionQuestion(screen);
}

/** Null: the caller is gone and nothing more is to be done. */
export async function answerSessionQuestion(
  tab: string,
  channel: "cloud" | "local",
  asked: SessionQuestion | null,
  choice: SessionChoice,
  stillWanted: () => boolean = () => true,
): Promise<SessionAnswerResult | null> {
  const now = await readSessionQuestion(tab, channel, stillWanted);
  if (!stillWanted()) return null;
  if (!sameQuestion(now, asked)) return { outcome: now ? "changed" : "gone", question: now };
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
  const after = await readSessionQuestion(tab, channel, stillWanted);
  if (!stillWanted()) return null;
  return {
    outcome: sameQuestion(after, asked) ? "still" : after ? "next" : "answered",
    question: after,
  };
}
