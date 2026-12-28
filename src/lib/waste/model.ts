/**
 * Waste seen while it happens (PRD compute-continuity R950, R951).
 *
 * Three kinds, each with a press that ends it. Every one is a sentence with
 * the time lost so far; what has no press that helps is not a finding at all.
 *
 *   older-check   an older run of a check still goes on while a newer run of
 *                 the same check on the same branch decides
 *   repeat-check  a check runs again on exactly the files it already passed
 *   full-machine  a computer is off or at full load, work waits for it, and
 *                 Loki Cloud could take that work
 *
 * Nothing here ever offers to stop something that may be a release: the
 * default branch and workflows named after a release are left alone.
 *
 * Pure: the caller reads GitHub, the status and the queue (watch.ts).
 */
import { MACHINE_THRESHOLDS } from "@/config/machine-thresholds";

/** What Loki reads of one GitHub run. */
export type CheckRun = {
  id: number;
  workflowId: number;
  workflow: string;
  event: string;
  status: string;
  conclusion: string | null;
  branch: string | null;
  /** The repository the branch is in: a fork's "main" is not this one's. */
  headRepo: number | null;
  /** The files it checks, as git names them; two commits can hold the same. */
  tree: string | null;
  createdAt: string;
  startedAt: string;
  /** Null while it goes on. */
  endedAt: string | null;
  /** The change's title, or the commit's first line. */
  title: string;
  /** It belongs to an open pull request. */
  onPull: boolean;
};

export type WasteAct =
  | { do: "stop-check"; projectId: string; runId: number }
  | { do: "move-starts"; commandIds: string[] }
  /** Send an AI tool to the project with this task (day.ts). */
  | { do: "have-fixed"; project: string; task: string };

export type Waste = {
  /** One per occurrence: put away once, it is not raised again. */
  key: string;
  /** Which reading it came from: a reading that failed closes nothing. */
  source: string;
  title: string;
  why: string;
  projectKey: string | null;
  act: WasteAct;
};

/** Metadata of a raised alert, as watch.ts writes it. */
type WasteMeta = Pick<Waste, "key" | "source" | "projectKey" | "act"> & {
  /** When the waste was last seen going on, in ms. */
  seenAt: number;
};

/** A workflow set to replace its own older runs does so within seconds. */
const SETTLE_MS = 45_000;
const START_WAIT_MS = 60_000;
/** Not seen for this long: over, or nobody is looking. */
const STALE_MS = 10 * 60_000;

const CHECK_EVENTS = new Set(["push", "pull_request"]);
const RELEASE = /deploy|release|publish|\bcd\b/i;

const ms = (iso: string) => Date.parse(iso);

/** "4 min", "less than a minute", "1 h 5 min". */
export function lostWords(lostMs: number): string {
  const minutes = Math.floor(lostMs / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ""}`;
}

const TITLE_MAX = 70;
const named = (title: string) => {
  const one = title.trim();
  return one.length > TITLE_MAX ? `${one.slice(0, TITLE_MAX - 1).trimEnd()}…` : one;
};

/** Checks of one repository that run for nothing now. */
export function wastedChecks(input: {
  project: { id: string; key: string };
  runs: readonly CheckRun[];
  defaultBranch: string;
  now: number;
}): Waste[] {
  const { project, now } = input;
  const checks = input.runs.filter(
    (r) => CHECK_EVENTS.has(r.event) && r.branch && !RELEASE.test(r.workflow),
  );
  const sameLine = (a: CheckRun, b: CheckRun) =>
    a.workflowId === b.workflowId && a.branch === b.branch && a.headRepo === b.headRepo;
  const found: Waste[] = [];
  for (const run of checks) {
    if (run.status !== "in_progress") continue;
    if (run.event === "push" && run.branch === input.defaultBranch) continue;
    const others = checks.filter((r) => r.id !== run.id && sameLine(r, run));
    const base = {
      source: `project:${project.id}`,
      projectKey: project.key,
      act: { do: "stop-check" as const, projectId: project.id, runId: run.id },
    };

    // Only a branch that a pull request checks: elsewhere a push may release.
    const checked = [run, ...others].some((r) => r.event === "pull_request");
    const newer = others.find(
      (r) =>
        r.id > run.id &&
        now - ms(r.createdAt) >= SETTLE_MS &&
        (r.status !== "completed" || r.conclusion === "success"),
    );
    if (checked && newer) {
      const lost = now - Math.max(ms(newer.createdAt), ms(run.startedAt));
      found.push({
        ...base,
        key: `older-check:${run.id}`,
        title: `The same check runs twice for “${named(run.title)}”: the older run has gone on for ${lostWords(lost)} although the newer one decides.`,
        why: "Stopping the older run loses nothing: GitHub goes by the newest result.",
      });
      continue;
    }

    // On a pull request GitHub wants a result on the newest commit, so a stopped
    // repeat would hold back the merge: raised only where nothing waits for it.
    if (run.event !== "push" || run.onPull || !run.tree) continue;
    const passed = others.find(
      (r) => r.id < run.id && r.tree === run.tree && r.conclusion === "success",
    );
    if (passed)
      found.push({
        ...base,
        key: `repeat-check:${run.id}`,
        title: `The check for “${named(run.title)}” repeats one that already passed on exactly the same files: ${lostWords(now - ms(run.startedAt))} so far.`,
        why: "The earlier result still stands when this run is stopped.",
      });
  }
  return found;
}

/** A computer that is off, or at full load, with work waiting for it that could run elsewhere. */
export function fullMachine(input: {
  machine: { name: string; on?: boolean; load1: number | null; cores: number | null };
  /** Starts waiting for it that Loki Cloud could take now, oldest first. */
  waiting: ReadonlyArray<{ id: string; askedAt: string }>;
  now: number;
}): Waste | null {
  const { machine, waiting } = input;
  const oldest = waiting[0];
  if (!oldest) return null;
  const off = machine.on === false;
  if (!off) {
    if (machine.load1 === null || !machine.cores) return null;
    if (machine.load1 < machine.cores * MACHINE_THRESHOLDS.load.perCore) return null;
  }
  const lost = input.now - ms(oldest.askedAt);
  if (!(lost >= START_WAIT_MS)) return null;
  const n = waiting.length;
  return {
    key: `full-machine:${oldest.id}`,
    source: "machines",
    projectKey: null,
    title: `${machine.name} is ${off ? "off" : "at full load"} and ${n === 1 ? "1 start waits" : `${n} starts wait`} ${off ? "for" : "behind"} it: ${lostWords(lost)} so far.`,
    why: "Loki Cloud is online and can start the same work now.",
    act: { do: "move-starts", commandIds: waiting.map((w) => w.id) },
  };
}

/** The words on the one press. */
export function pressWords(act: WasteAct): { go: string; going: string } {
  switch (act.do) {
    case "stop-check":
      return { go: "Stop it", going: "Stopping it…" };
    case "move-starts":
      return { go: "Run it on Loki Cloud", going: "Moving it…" };
    case "have-fixed":
      return { go: "Have it fixed", going: "Sending it…" };
  }
}

/** The recorded waste of an alert, or null when it is not one Loki can act on. */
export function wasteMeta(raw: unknown): WasteMeta | null {
  const m = (raw ?? {}) as Partial<Record<keyof WasteMeta, unknown>>;
  if (typeof m.key !== "string" || typeof m.source !== "string" || typeof m.seenAt !== "number")
    return null;
  const base = {
    key: m.key,
    source: m.source,
    seenAt: m.seenAt,
    projectKey: typeof m.projectKey === "string" ? m.projectKey : null,
  };
  const act = (m.act ?? {}) as Record<string, unknown>;
  if (
    act.do === "stop-check" &&
    typeof act.projectId === "string" &&
    typeof act.runId === "number" &&
    Number.isSafeInteger(act.runId)
  )
    return { ...base, act: { do: "stop-check", projectId: act.projectId, runId: act.runId } };
  if (act.do === "move-starts" && Array.isArray(act.commandIds)) {
    const commandIds = act.commandIds.filter((id): id is string => typeof id === "string");
    return commandIds.length > 0 ? { ...base, act: { do: "move-starts", commandIds } } : null;
  }
  if (act.do === "have-fixed" && typeof act.project === "string" && typeof act.task === "string")
    return { ...base, act: { do: "have-fixed", project: act.project, task: act.task } };
  return null;
}

/** Still going on, as far as anyone looked: an alert for something over is not shown. */
export function wasteIsNow(raw: unknown, now: number): boolean {
  const meta = wasteMeta(raw);
  return meta !== null && now - meta.seenAt < STALE_MS;
}

/** What to do with the raised alerts, given what is wasted now. */
export function planWasteAlerts(input: {
  found: readonly Waste[];
  /** Raised lately, put away or not. */
  before: ReadonlyArray<{ id: string; dismissed: boolean | null; metadata: unknown }>;
  /** Readings that worked this time. */
  read: ReadonlySet<string>;
}): { raise: Waste[]; reword: Array<{ id: string; waste: Waste }>; close: string[] } {
  const byKey = new Map(input.found.map((w) => [w.key, w]));
  const known = new Set<string>();
  const reword: Array<{ id: string; waste: Waste }> = [];
  const close: string[] = [];
  for (const row of input.before) {
    const meta = wasteMeta(row.metadata);
    if (!meta) continue;
    known.add(meta.key);
    if (row.dismissed) continue;
    const waste = byKey.get(meta.key);
    if (waste) reword.push({ id: row.id, waste });
    else if (input.read.has(meta.source)) close.push(row.id);
  }
  return { raise: input.found.filter((w) => !known.has(w.key)), reword, close };
}
