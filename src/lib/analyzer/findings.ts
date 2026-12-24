/**
 * Where shipping time went, and what was thrown away (PRD compute-continuity
 * R925). Pure: records in, sentences out.
 *
 * Every run is classed exactly once, so no second is counted twice:
 *   abandoned   its change was closed without merging
 *   superseded  cancelled, because a newer push replaced it
 *   failed      it failed (before the merge or after)
 *   useful      everything else
 * "Thrown away" is the first three. A failed run is not always waste (a check
 * that catches a real fault did its job), so the findings say what failed and
 * how often, and leave the judgement to the reader.
 */
import type { Change, ChangeRef, Finding, Job, Report, Run } from "./model";

const ms = (iso: string | null) => (iso ? Date.parse(iso) : NaN);
const secondsBetween = (a: string | null, b: string | null): number | null => {
  const d = (ms(b) - ms(a)) / 1000;
  return Number.isFinite(d) && d >= 0 ? d : null;
};
export const runSeconds = (r: Run): number => secondsBetween(r.startedAt, r.endedAt) ?? 0;

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** 95 → "1 min 35 s"; 7500 → "2 h 5 min". Seconds are dropped above an hour. */
export function span(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const ref = (c: Change): ChangeRef => ({ number: c.number, title: c.title, url: c.url });
/** "unit (2/3)" and "unit (3/3)" are one job run on three machines. */
const jobFamily = (name: string) => name.replace(/\s*\(\d+\/\d+\)\s*$/, "");
const failedJobs = (r: Run): Job[] => (r.jobs ?? []).filter((j) => j.conclusion === "failure");
const failedStepOf = (j: Job) => j.steps.find((s) => s.failed)?.name ?? null;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const day = (iso: string) => iso.slice(0, 10);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-12-14" → "14 Dec". The window is a week, so the year adds nothing. */
const dayName = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

export function analyze(
  changes: readonly Change[],
  meta: { repo: string; isPrivate: boolean | null; from: string; to: string },
  /** What slowed the project's sessions (waits.ts), ranked with the rest. */
  sessions: readonly Finding[] = [],
): Report {
  const merged = changes.filter((c) => c.mergedAt);
  const abandoned = changes.filter((c) => c.closedAt && !c.mergedAt);
  const kept = changes.filter((c) => !(c.closedAt && !c.mergedAt));
  const allRuns = changes.flatMap((c) => [...c.before, ...c.after]);
  const findings: Finding[] = [];

  // ── A step that failed only after the merge ────────────────────────────────
  const afterRuns = merged
    .flatMap((c) => c.after.map((r) => ({ c, r })))
    .sort((a, b) => a.r.startedAt.localeCompare(b.r.startedAt));
  const lateFailures = afterRuns.filter((x) => x.r.conclusion === "failure");
  if (lateFailures.length > 0) {
    const steps = new Map<string, number>();
    let red = 0;
    let stillRed = false;
    for (const { c, r } of lateFailures) {
      const names = failedJobs(r).map((j) => failedStepOf(j) ?? j.name);
      for (const n of names.length ? names : [r.workflow]) steps.set(n, (steps.get(n) ?? 0) + 1);
      const next = afterRuns.find(
        (x) =>
          x.r.workflow === r.workflow &&
          x.r.conclusion === "success" &&
          x.r.startedAt > r.startedAt,
      );
      const s = next ? secondsBetween(c.mergedAt, next.r.endedAt) : null;
      if (s === null) stillRed = true;
      else red += s;
    }
    const failedChanges = [...new Set(lateFailures.map((x) => x.c))];
    const named = [...steps].map(([n, k]) => `"${n}" (${plural(k, "time")})`).join(", ");
    findings.push({
      id: "failed-after-merge",
      lostSeconds: red || null,
      headline: `${failedChanges.length} of ${plural(merged.length, "merged change")} failed a step after the merge.`,
      detail:
        `The failing steps: ${named}. By then the change is already in the main copy, so the repair is a second change with its own checks and its own release.` +
        (red ? ` The main copy stayed red for ${span(red)} in all.` : "") +
        (stillRed ? " It has not passed again since." : ""),
      fix: "Run that step on the pull request, where a failure costs one more push.",
      changes: failedChanges.map(ref),
    });
  }

  // ── Runs replaced by a newer push ──────────────────────────────────────────
  const superseded = kept.flatMap((c) =>
    c.before.filter((r) => r.conclusion === "cancelled").map((r) => ({ c, r })),
  );
  if (superseded.length > 0) {
    const lost = sum(superseded.map((x) => runSeconds(x.r)));
    const perChange = new Map<Change, number>();
    for (const { c } of superseded) perChange.set(c, (perChange.get(c) ?? 0) + 1);
    const [worst, worstCount] = [...perChange].sort((a, b) => b[1] - a[1])[0]!;
    findings.push({
      id: "superseded",
      lostSeconds: lost,
      headline: `${plural(superseded.length, "check run")} ${superseded.length === 1 ? "was" : "were"} cancelled by a newer push: ${span(lost)} of run time with no result.`,
      detail: `Across ${plural(perChange.size, "change")}.${worstCount > 1 ? ` Most on #${worst.number} (${worstCount}).` : ""} Every push starts the whole check again and stops the one before it.`,
      fix: "Push once, when the work is finished.",
      changes: [...perChange.keys()].map(ref),
    });
  }

  // ── Failures before the merge ──────────────────────────────────────────────
  const failures = kept.flatMap((c) =>
    c.before.filter((r) => r.conclusion === "failure").map((r) => ({ c, r })),
  );
  const families = new Map<string, { changes: Set<Change>; times: number; seconds: number }>();
  for (const { c, r } of failures) {
    for (const family of new Set(failedJobs(r).map((j) => jobFamily(j.name)))) {
      const f = families.get(family) ?? { changes: new Set(), times: 0, seconds: 0 };
      f.changes.add(c);
      f.times += 1;
      f.seconds += runSeconds(r);
      families.set(family, f);
    }
  }
  const repeats = [...families].filter(([, f]) => f.changes.size >= 2);
  for (const [family, f] of repeats) {
    findings.push({
      id: "repeat-failure",
      lostSeconds: f.seconds,
      headline: `The job "${family}" failed in ${f.changes.size} different changes (${plural(f.times, "time")}).`,
      detail: `Those runs took ${span(f.seconds)}. A job that fails in changes that have nothing in common is usually failing for its own reason, not theirs.`,
      fix: "Read what the failures share before running it again. A re-run that passes hides the fault and keeps the cost.",
      changes: [...f.changes].map(ref),
    });
  }
  const repeatFamilies = new Set(repeats.map(([n]) => n));
  const single = failures.filter(
    ({ r }) => !failedJobs(r).some((j) => repeatFamilies.has(jobFamily(j.name))),
  );
  if (single.length > 0) {
    const lost = sum(single.map((x) => runSeconds(x.r)));
    const cs = [...new Set(single.map((x) => x.c))];
    findings.push({
      id: "failed-before-pass",
      lostSeconds: lost,
      headline: `${plural(single.length, "check run")} failed before the merge: ${span(lost)} of run time.`,
      detail: `Across ${plural(cs.length, "change")}. This is the check doing its work, and it is still the slow way to find a fault: each one is a full run and another push.`,
      fix: "Before pushing, run the one test that covers what changed.",
      changes: cs.map(ref),
    });
  }

  // ── Started again by hand ──────────────────────────────────────────────────
  const restarted = changes.flatMap((c) =>
    [...c.before, ...c.after].filter((r) => r.attempt > 1).map((r) => ({ c, r })),
  );
  if (restarted.length > 0) {
    const cs = [...new Set(restarted.map((x) => x.c))];
    findings.push({
      id: "restarted",
      lostSeconds: null,
      headline: `${plural(restarted.length, "run")} ${restarted.length === 1 ? "was" : "were"} started again with no change to the code.`,
      detail: `Across ${plural(cs.length, "change")}. The earlier attempt's time is not in the records, so no time is given here.`,
      fix: "If the second attempt passed, the step fails at random. That step is the thing to repair.",
      changes: cs.map(ref),
    });
  }

  // ── Many merges in a day ───────────────────────────────────────────────────
  const perDay = new Map<string, Change[]>();
  for (const c of merged)
    perDay.set(day(c.mergedAt!), [...(perDay.get(day(c.mergedAt!)) ?? []), c]);
  const busiest = [...perDay].sort((a, b) => b[1].length - a[1].length)[0];
  if (busiest && busiest[1].length >= 4) {
    const perMerge = median(merged.map((c) => sum(c.after.map(runSeconds))).filter((s) => s > 0));
    findings.push({
      id: "many-merges",
      lostSeconds: null,
      headline: `${busiest[1].length} changes were merged on ${dayName(busiest[0])}. Each merge is its own build and release.`,
      detail:
        perMerge === null
          ? "No run was recorded after those merges, so their cost is not known."
          : `A merge is followed by a median ${span(perMerge)} of run time, so that day's merges cost about ${span(perMerge * busiest[1].length)}. How many of them could have been one change is a judgement the records cannot make.`,
      fix: "Put related work on one branch and open one pull request for it.",
      changes: busiest[1].map(ref),
    });
  }

  // ── Checked, then closed without merging ───────────────────────────────────
  const abandonedRuns = abandoned.flatMap((c) => c.before);
  if (abandoned.length > 0 && abandonedRuns.length > 0) {
    const lost = sum(abandonedRuns.map(runSeconds));
    findings.push({
      id: "closed-unmerged",
      lostSeconds: lost,
      headline: `${plural(abandoned.length, "change")} ${abandoned.length === 1 ? "was" : "were"} closed without merging, after ${span(lost)} of checks.`,
      detail: "Nothing is wrong with dropping an experiment. It is listed so the total adds up.",
      fix: "Worth a look only if it keeps happening.",
      changes: abandoned.map(ref),
    });
  }

  // ── Waiting for a machine ──────────────────────────────────────────────────
  const waits = allRuns
    .flatMap((r) => r.jobs ?? [])
    .map((j) => secondsBetween(j.queuedAt, j.startedAt))
    .filter((s): s is number => s !== null);
  const wait = median(waits);
  if (wait !== null && wait >= 30) {
    findings.push({
      id: "queue",
      lostSeconds: null,
      headline: `Jobs waited a median ${span(wait)} for a machine before they started.`,
      detail: `Read from ${plural(waits.length, "job")}. This is time when nothing runs.`,
      fix: "A second source of machines removes this wait.",
      changes: [],
    });
  }

  // ── Where a passing check spends its time ──────────────────────────────────
  const passing = kept.flatMap((c) => c.before.filter((r) => r.conclusion === "success"));
  const byWorkflow = new Map<string, Run[]>();
  for (const r of passing) byWorkflow.set(r.workflow, [...(byWorkflow.get(r.workflow) ?? []), r]);
  const slowest = [...byWorkflow]
    .map(([name, runs]) => ({ name, runs, med: median(runs.map(runSeconds)) ?? 0 }))
    .sort((a, b) => b.med - a.med)[0];
  if (slowest && slowest.med > 0) {
    const jobTimes = new Map<string, number[]>();
    const stepTimes = new Map<string, Map<string, number[]>>();
    for (const r of slowest.runs)
      for (const j of r.jobs ?? []) {
        const s = secondsBetween(j.startedAt, j.endedAt);
        if (s === null || j.conclusion !== "success") continue;
        jobTimes.set(j.name, [...(jobTimes.get(j.name) ?? []), s]);
        const steps = stepTimes.get(j.name) ?? new Map<string, number[]>();
        for (const st of j.steps)
          if (st.seconds !== null) steps.set(st.name, [...(steps.get(st.name) ?? []), st.seconds]);
        stepTimes.set(j.name, steps);
      }
    const longestJob = [...jobTimes]
      .map(([name, t]) => ({ name, med: median(t)! }))
      .sort((a, b) => b.med - a.med)[0];
    const longestStep = longestJob
      ? [...(stepTimes.get(longestJob.name) ?? [])]
          .map(([name, t]) => ({ name, med: median(t)! }))
          .sort((a, b) => b.med - a.med)[0]
      : undefined;
    findings.push({
      id: "where-time-goes",
      lostSeconds: null,
      headline: `A passing check takes a median ${span(slowest.med)} (${plural(slowest.runs.length, "run")} of "${slowest.name}").`,
      detail: longestJob
        ? `Its longest job is "${longestJob.name}" at ${span(longestJob.med)}` +
          (longestStep
            ? `, and that job's longest step is "${longestStep.name}" at ${span(longestStep.med)}.`
            : ".")
        : "Its jobs were not read for this report.",
      fix: longestJob
        ? "The check can never be shorter than its longest job. Make that one smaller first: split it or keep what it installs between runs."
        : "Read the jobs to see which one sets the time.",
      changes: [],
    });
  }

  // Worst first: measured time, then the ones with a count only, in the order found.
  const ranked = [...findings, ...sessions]
    .map((f, i) => ({ f, i }))
    .sort((a, b) => (b.f.lostSeconds ?? -1) - (a.f.lostSeconds ?? -1) || a.i - b.i)
    .map((x) => x.f);

  const thrown = (r: Run, c: Change) =>
    (c.closedAt && !c.mergedAt) || r.conclusion === "cancelled" || r.conclusion === "failure";
  return {
    ...meta,
    numbers: {
      opened: changes.length,
      merged: merged.length,
      closedUnmerged: abandoned.length,
      stillOpen: changes.length - merged.length - abandoned.length,
      medianOpenToMergeSeconds: median(
        merged
          .map((c) => secondsBetween(c.openedAt, c.mergedAt))
          .filter((s): s is number => s !== null),
      ),
      runs: allRuns.length,
      runSeconds: sum(allRuns.map(runSeconds)),
      thrownAwaySeconds: sum(
        changes.flatMap((c) =>
          [...c.before, ...c.after].filter((r) => thrown(r, c)).map(runSeconds),
        ),
      ),
    },
    findings: ranked,
    notMeasured: [
      "Run time is how long each run lasted from start to end. Jobs inside a run work side by side, so machine time is higher.",
      "When the new version went live is not in these records.",
      "Sessions that were not started through Loki, and sessions working side by side: their waits are added up.",
      "Work done twice, such as the same app built by two jobs, is not detected yet.",
    ],
  };
}
