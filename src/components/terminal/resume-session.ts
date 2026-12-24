"use client";

import { useState } from "react";
import { resumeAfterStopPrompt, type BoxStopWhy } from "@/lib/agent-execution/box-watch";
import { resumeAfterEndPrompt, type SessionEnd } from "@/lib/session-end";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { sessionLine } from "./session-names";

/** The builder's refusal of a queued resume, in its words; null while it may still work. */
async function refusalOf(statusUrl: string, tries = 10): Promise<string | null> {
  for (let i = 0; i < tries; i++) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    const body = (await fetch(statusUrl)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as {
      executed?: boolean;
      rejected?: boolean;
      rejectedReason?: string;
      held?: { line?: string };
    } | null;
    if (body?.rejected) {
      return `It was not reopened: ${(body.rejectedReason ?? "the computer refused it").replace(/^session-ended:\s*/, "")}`;
    }
    if (body?.held?.line) return `It is waiting to be reopened. ${body.held.line}`;
    if (body?.executed) return null;
  }
  return null;
}

/**
 * Reopen an ended session in its own folder, on its own conversation: what
 * "Resume" does wherever a session is listed.
 */
export async function resumeSession(
  s: Pick<SessionIndexRow, "tab" | "projectKey" | "title" | "folder" | "runId" | "provider"> & {
    stopped?: { why: BoxStopWhy } | null;
    ended?: SessionEnd | null;
  },
): Promise<{ ok: boolean; note: string }> {
  if (!s.tab) return { ok: false, note: "This session has no tab to reopen." };
  try {
    const res = await fetch("/api/control/tab-inject", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tab: s.tab,
        session: "resume",
        ...(s.runId ? { runId: s.runId } : {}),
        prompt: s.ended
          ? resumeAfterEndPrompt(s.ended)
          : resumeAfterStopPrompt(s.stopped?.why ?? null, s.folder ?? null),
      }),
    });
    const body = (await res.json().catch(() => null)) as {
      error?: string;
      statusUrl?: string;
    } | null;
    if (!res.ok) {
      const raw = body?.error ?? "";
      const note = /home terminal|POST \/api\//i.test(raw)
        ? "This session cannot be reopened from here. Open its details, or start a new session."
        : raw && !/[{[]/.test(raw) && raw.length < 160
          ? raw
          : "Could not resume this session.";
      return { ok: false, note };
    }
    const refused = body?.statusUrl ? await refusalOf(body.statusUrl) : null;
    if (refused) return { ok: false, note: refused };
    return { ok: true, note: `${sessionLine(s)} is being reopened.` };
  } catch {
    return { ok: false, note: "Could not reach Loki. Check your connection and try again." };
  }
}

/** Resume from a list: which row is busy, and what came of it, beside the row. */
export function useResume(onResumed: () => void) {
  const [busy, setBusy] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ id: string; note: string } | null>(null);
  const resume = async (s: SessionIndexRow) => {
    if (busy) return;
    setBusy(s.id);
    setAnswer(null);
    const r = await resumeSession(s);
    setAnswer({ id: s.id, note: r.note });
    setBusy(null);
    if (r.ok) onResumed();
  };
  return { busy, answer, resume };
}
