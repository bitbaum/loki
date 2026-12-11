"use client";

import { useEffect, useState } from "react";
import { liveStepWords } from "@/lib/loki/step-words";
import type { LiveTurn } from "@/hooks/use-loki-stream";

/**
 * "12s · Looking through your projects" — the live line under a Loki turn in flight,
 * with its clock. A turn runs tens of seconds; "Working on it" with no clock
 * is, on a phone, indistinguishable from a hang. Shared by the terminal's
 * Loki rail and the prompt library's Run sheet.
 */
export function useLiveStatus(live: LiveTurn | null): string | undefined {
  const [now, setNow] = useState(() => Date.now());
  const since = live?.startedAt ?? 0;
  useEffect(() => {
    if (!since) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [since]);
  if (!live || !since) return undefined;
  const s = Math.max(0, Math.floor((now - since) / 1000));
  const clock = s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
  // The current step in plain words (lib/loki/step-words): never a raw tool
  // name, and the generic line only when nothing more specific is known.
  const doing = liveStepWords({
    status: live.status,
    runningTools: live.tools.filter((t) => t.phase === "start").map((t) => t.name),
    round: live.round,
    answering: live.preview.trim().length > 0,
  });
  return `${clock} · ${doing}`;
}
