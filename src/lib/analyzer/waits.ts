/**
 * Where the time of a project's AI sessions went (R139): read from the run
 * ledger (db/schema/run-events), where every step of a run is written down as
 * it happens. The second half of the shipping report, whose first half is what
 * GitHub's checks cost (findings.ts).
 *
 * Each stretch between two entries belongs to one kind, so no minute counts
 * twice, and a stretch names the entry it was read from. What no entry says is
 * called quiet, never guessed at. Pure.
 */
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import { askingReason } from "@/lib/session-waiting-events";
import { median, span } from "./findings";
import type { Finding } from "./model";

export type WaitKind = "start" | "answer" | "limit" | "stopped" | "quiet" | "working";

export type LedgerEvent = { kind: string; at: number; reason?: string | null };
export type LedgerRun = {
  id: string;
  startedAt: number;
  finishedAt: number | null;
  events: readonly LedgerEvent[];
};

export type Stretch = { kind: WaitKind; from: number; to: number; source: string };

/** A working session reports at least this often; longer silence is quiet. */
export const QUIET_AFTER_MS = 10 * 60_000;
/** A cause under this is not worth a line. */
const WORTH_SAYING_S = 5 * 60;

const ASKING = askingReason("");
const STARTING = new Set(["dispatched", "claimed", "launched", "submitted"]);
const WORKING = new Set(["generating", "progress"]);

function kindAfter(event: LedgerEvent): WaitKind | null {
  if (STARTING.has(event.kind)) return "start";
  if (WORKING.has(event.kind)) return "working";
  if (event.kind === "handoff") return "quiet";
  if (event.kind !== "blocked") return null;
  const reason = event.reason ?? "";
  if (reason === askingReason("limit") || looksLikeAgentQuotaIssue(reason)) return "limit";
  if (reason.startsWith(ASKING) || /^agent is (?:asking|not signed in)/.test(reason))
    return "answer";
  return "stopped";
}

/** One run's life as stretches, oldest first, cut to the time asked about. */
export function stretchesOf(run: LedgerRun, window: { from: number; to: number }): Stretch[] {
  const end = Math.min(run.finishedAt ?? window.to, window.to);
  const marks = [...run.events]
    .sort((a, b) => a.at - b.at)
    .flatMap((e) => {
      const kind = kindAfter(e);
      return kind ? [{ kind, at: e.at, source: e.kind }] : [];
    });
  const out: Stretch[] = [];
  const add = (kind: WaitKind, from: number, to: number, source: string) => {
    const a = Math.max(from, window.from);
    const b = Math.min(to, end);
    if (b <= a) return;
    const last = out.at(-1);
    if (last && last.kind === kind && last.to === a) last.to = b;
    else out.push({ kind, from: a, to: b, source });
  };
  marks.forEach((mark, i) => {
    const next = marks[i + 1]?.at ?? end;
    if (mark.kind !== "working") return add(mark.kind, mark.at, next, mark.source);
    const spoke = Math.min(next, mark.at + QUIET_AFTER_MS);
    add("working", mark.at, spoke, mark.source);
    add("quiet", spoke, next, mark.source);
  });
  return out;
}

const WORDS: Record<
  Exclude<WaitKind, "working">,
  { id: Finding["id"]; headline: (n: string, t: string) => string; detail: string; fix: string }
> = {
  start: {
    id: "sessions-starting",
    headline: (n, t) => `${n} waited ${t} between being asked for and starting to work.`,
    detail: "From the moment Loki sent the work to the first sign of an answer.",
    fix: "Connect a second machine, or let more sessions run at once under Compute.",
  },
  answer: {
    id: "sessions-asking",
    headline: (n, t) => `${n} waited ${t} for an answer from you.`,
    detail: "From the question on the screen to the next sign of work.",
    fix: "Answer from the Inbox when it says so, or start routine work at a permission level that asks less.",
  },
  limit: {
    id: "sessions-limit",
    headline: (n, t) => `${n} stood still for ${t} because the AI tool had run out.`,
    detail: "From the limit message to the next sign of work, or to the end of the session.",
    fix: "Set a second AI tool to automatic under Compute, so the work goes on with it.",
  },
  stopped: {
    id: "sessions-stopped",
    headline: (n, t) => `${n} stood still for ${t} after something went wrong.`,
    detail: "From the failure to the next sign of work, or to the end of the session.",
    fix: "Open the last one under Activity: it says what went wrong.",
  },
  quiet: {
    id: "sessions-quiet",
    headline: (n, t) => `${n} stayed open for ${t} without doing anything Loki could see.`,
    detail: `Counted from ${QUIET_AFTER_MS / 60_000} minutes after the last sign of work, or from the session's own report that it was done.`,
    fix: "End a session that is done, or give it the next piece of work.",
  },
};

/** What slowed the sessions down, the most time first. */
export function waitFindings(
  runs: readonly LedgerRun[],
  window: { from: number; to: number },
): Finding[] {
  const per = new Map<WaitKind, number[]>();
  for (const run of runs) {
    const own = new Map<WaitKind, number>();
    for (const s of stretchesOf(run, window))
      own.set(s.kind, (own.get(s.kind) ?? 0) + (s.to - s.from) / 1000);
    for (const [kind, seconds] of own) per.set(kind, [...(per.get(kind) ?? []), seconds]);
  }
  return (Object.keys(WORDS) as Array<keyof typeof WORDS>)
    .flatMap((kind): Finding[] => {
      const times = per.get(kind) ?? [];
      const total = times.reduce((a, b) => a + b, 0);
      if (total < WORTH_SAYING_S) return [];
      const { id, headline, detail, fix } = WORDS[kind];
      const n = times.length === 1 ? "1 session" : `${times.length} sessions`;
      const spread =
        times.length > 1
          ? ` The longest was ${span(Math.max(...times))}, the middle one ${span(median(times)!)}.`
          : "";
      return [
        {
          id,
          lostSeconds: total,
          headline: headline(n, span(total)),
          detail: `${detail}${spread} Read from Loki's own record of each session it started.`,
          fix,
          changes: [],
        },
      ];
    })
    .sort((a, b) => b.lostSeconds! - a.lostSeconds!);
}
