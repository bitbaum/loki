/**
 * What Loki did by itself, as Activity lines (redesign PRD 0A.2 and 6.6): the
 * watchdog resuming or pausing a PRD build, and a machine stopping a session
 * whose box froze or held too much memory. Each names the machine by its own
 * name. A cleanup a person confirmed on Compute is here too, with the space it
 * freed. Moving work between machines has its kind (`machine_move`); nothing
 * records it yet, so none is listed.
 */
import {
  stoppedLaneShort,
  warnedLaneSentence,
  type StoppedLane,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";

import { cleanupWords, type CleanupRecord } from "@/lib/machines/cleanup-record";

export type SystemLineKind =
  | "watchdog"
  | "machine_stop"
  | "machine_warn"
  /** Reserved: written when work is moved between machines (R12). */
  | "machine_move"
  /** A machine was cleaned up (R12, R74, 7.4). */
  | "machine_cleanup";

export type SystemLine = {
  id: string;
  kind: SystemLineKind;
  /** ISO. */
  at: string;
  text: string;
  /** Where it opens. */
  href: string;
  tone: "neutral" | "warning";
};

export function systemLines(input: {
  watchdog: ReadonlyArray<{ id: string; at: Date; action: string; text: string }>;
  machines: ReadonlyArray<{
    name: string | null;
    stopped: readonly StoppedLane[];
    warned?: readonly WarnedLane[];
    lastCleanup?: CleanupRecord | null;
  }>;
  /** Only what happened at or after this time. */
  sinceMs: number;
}): SystemLine[] {
  const lines: SystemLine[] = [];
  for (const event of input.watchdog) {
    if (!event.text || event.at.getTime() < input.sinceMs) continue;
    lines.push({
      id: `watchdog:${event.id}`,
      kind: "watchdog",
      at: event.at.toISOString(),
      text: event.text,
      href: "/inbox",
      tone: event.action === "paused" ? "warning" : "neutral",
    });
  }
  for (const machine of input.machines) {
    for (const stop of machine.stopped) {
      const at = Date.parse(stop.at);
      if (!Number.isFinite(at) || at < input.sinceMs) continue;
      lines.push({
        id: `stop:${machine.name ?? "machine"}:${stop.tab}:${stop.at}`,
        kind: "machine_stop",
        at: new Date(at).toISOString(),
        text: `${machine.name ?? "A machine"}: ${stoppedLaneShort(stop)} (${stop.tab}). Its work is kept; Resume opens it in the same folder.`,
        href: `/terminal?tab=${encodeURIComponent(stop.tab)}`,
        tone: "warning",
      });
    }
    const cleaned = machine.lastCleanup;
    if (cleaned && Date.parse(cleaned.at) >= input.sinceMs) {
      lines.push({
        id: `cleanup:${machine.name ?? "machine"}:${cleaned.at}`,
        kind: "machine_cleanup",
        at: cleaned.at,
        text: `${machine.name ?? "A machine"}: ${cleanupWords(cleaned)}`,
        href: "/compute",
        tone: "neutral",
      });
    }
    for (const warn of machine.warned ?? []) {
      const at = Date.parse(warn.at);
      if (!Number.isFinite(at) || at < input.sinceMs) continue;
      lines.push({
        id: `warn:${machine.name ?? "machine"}:${warn.tab}:${warn.at}`,
        kind: "machine_warn",
        at: new Date(at).toISOString(),
        text: `${machine.name ?? "A machine"}: ${warnedLaneSentence(warn)} (${warn.tab}).`,
        href: `/terminal?tab=${encodeURIComponent(warn.tab)}`,
        tone: "warning",
      });
    }
  }
  return lines.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
