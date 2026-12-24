/**
 * What Loki did by itself, as Activity lines (redesign PRD 0A.2 and 6.6): the
 * watchdog resuming or pausing a PRD build, and a machine stopping a session
 * whose box froze or held too much memory. Each names the machine by its own
 * name. A cleanup a person confirmed on Compute is here too, with the space it
 * freed, and so is work that moved to another machine.
 */
import {
  stoppedLaneShort,
  warnedLaneSentence,
  type StoppedLane,
  type WarnedLane,
} from "@/lib/agent-execution/box-watch";

import { cleanupWords, type CleanupRecord } from "@/lib/machines/cleanup-record";
import { DEFAULT_MACHINE_NAMES, type MachineNames } from "@/lib/machine-name";
import { projectTitle } from "@/lib/project-display";

export type SystemLineKind =
  | "watchdog"
  | "machine_stop"
  | "machine_warn"
  /** Work moved to another machine (R12). */
  | "machine_move"
  /** A machine was cleaned up (R12, R74, 7.4). */
  | "machine_cleanup"
  /** A new session was held, started, cancelled or refused (R33). */
  | "launch";

/** One New session start, as the queue has it. */
export type LaunchFacts = {
  id: string;
  tab: string;
  /** Its name, or the project. */
  title: string;
  askedAt: Date;
  heldAt: Date | null;
  /** Why it was held, as a sentence. */
  heldLine: string | null;
  endedAt: Date | null;
  ok: boolean;
  cancelled: boolean;
  error: string | null;
};

function launchLines(l: LaunchFacts): SystemLine[] {
  const base = {
    kind: "launch" as const,
    href: `/terminal?tab=${encodeURIComponent(l.tab)}`,
    tone: "neutral" as const,
  };
  const out: SystemLine[] = [];
  if (l.heldAt)
    out.push({
      ...base,
      id: `launch:${l.id}:held`,
      at: l.heldAt.toISOString(),
      text: `“${l.title}” had to wait. ${l.heldLine ?? "There was no free place."}`,
    });
  if (l.endedAt)
    out.push({
      ...base,
      id: `launch:${l.id}:end`,
      at: l.endedAt.toISOString(),
      ...(l.cancelled
        ? { text: `“${l.title}” was cancelled before it started.` }
        : l.ok
          ? { text: `“${l.title}” started.` }
          : {
              text: `“${l.title}” could not start${l.error ? `: ${l.error}` : "."}`,
              tone: "warning" as const,
            }),
    });
  return out;
}

/** Work that went to another machine, as it was written down. */
export type MoveFacts = {
  id: string;
  at: Date;
  tab: string;
  title: string;
  from: "cloud" | "local";
  to: "cloud" | "local";
};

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
  /** New session starts, newest first. */
  launches?: readonly LaunchFacts[];
  moves?: readonly MoveFacts[];
  /** What the machines are called, for the moves. */
  names?: MachineNames;
  /** Only what happened at or after this time. */
  sinceMs: number;
}): SystemLine[] {
  const lines: SystemLine[] = (input.launches ?? [])
    .flatMap(launchLines)
    .filter((line) => Date.parse(line.at) >= input.sinceMs);
  const names = input.names ?? DEFAULT_MACHINE_NAMES;
  for (const move of input.moves ?? []) {
    if (move.at.getTime() < input.sinceMs) continue;
    lines.push({
      id: `move:${move.id}`,
      kind: "machine_move",
      at: move.at.toISOString(),
      text: `“${move.title}” moved from ${names[move.from]} to ${names[move.to]}.`,
      href: `/terminal?tab=${encodeURIComponent(move.tab)}&source=${move.to === "local" ? "machine" : "cloud"}`,
      tone: "neutral",
    });
  }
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
        text: `${projectTitle({ name: stop.tab })} on ${machine.name ?? "a machine"}. ${stoppedLaneShort(stop)}. ${
          stop.filesKept === false
            ? "Its uncommitted files could not be copied first, so check them when you resume it."
            : "Its work is kept; Resume opens it in the same folder."
        }`,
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
        text: `${projectTitle({ name: warn.tab })} on ${machine.name ?? "a machine"}. ${warnedLaneSentence(warn)}`,
        href: `/terminal?tab=${encodeURIComponent(warn.tab)}`,
        tone: "warning",
      });
    }
  }
  return lines.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
