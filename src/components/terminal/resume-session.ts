"use client";

import { useState } from "react";
import { resumeAfterStopPrompt, type BoxStopWhy } from "@/lib/agent-execution/box-watch";
import { resumeAfterEndPrompt, type SessionEnd } from "@/lib/session-end";
import type { SessionIndexRow } from "@/lib/session-index-load";
import { isBuilderChannel } from "@/lib/constants/statuses";
import { commandRefusal } from "./command-refusal";
import { sessionLine } from "./session-names";

/**
 * Reopen an ended session in its own folder, on its own conversation: what
 * "Resume" does wherever a session is listed.
 */
export async function resumeSession(
  s: Pick<SessionIndexRow, "tab" | "projectKey" | "title" | "folder" | "runId" | "provider"> & {
    machine?: string;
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
        ...(isBuilderChannel(s.machine) ? { channel: s.machine } : {}),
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
    const refused = body?.statusUrl ? await commandRefusal(body.statusUrl) : null;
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
