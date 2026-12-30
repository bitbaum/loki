/**
 * The three answers at the top of Compute, from one reading (R75, R94).
 * What works and waits comes from lib/status/work-now, as everywhere else;
 * GitHub's checks are added here, so the page cannot say both "nothing is
 * running" and "37 jobs are running".
 */
import type { CapacitySummary } from "@/lib/compute/capacity";
import { workingWords, workName, type WorkNow } from "@/lib/status/work-now";

export type PageCiJob = {
  conclusion: string | null;
  status: string;
};

export type WaitingGroup = {
  name: string;
  count: number;
  why: string;
  /** Null for one started outside Loki: there is no screen of it here. */
  href: string | null;
};

export type ComputePageNow = {
  running: boolean;
  runningLine: string;
  worksLine: string;
  outLine: string;
  offLine: string | null;
  nextLine: string;
  waiting: WaitingGroup[];
  outsideLine: string | null;
};

const liveCi = (job: PageCiJob) => !job.conclusion && job.status !== "completed";

export function computePageNow(input: {
  /** What works and waits now (lib/status/work-now). */
  work: WorkNow;
  ciJobs: readonly PageCiJob[];
  ciRead: boolean;
  /** Why GitHub was not read, when `ciRead` is false. */
  ciReason?: string | null;
  capacity: CapacitySummary | null;
  /** Each machine's working places taken, as the builder itself counts them
   *  when it decides whether a new start may begin. */
  places?: readonly { name: string; online: boolean; placesTaken?: number | null }[];
}): ComputePageNow {
  const { work } = input;
  const working = workingWords(work);
  const waitingMap = new Map<string, WaitingGroup>();
  for (const entry of work.waiting) {
    const name = workName(entry);
    const key = `${name}|${entry.machine ?? ""}|${entry.line}`;
    const prev = waitingMap.get(key);
    if (prev) prev.count += 1;
    else
      waitingMap.set(key, {
        name,
        count: 1,
        why: entry.machine ? `${entry.line}, on ${entry.machine}` : entry.line,
        href: entry.tab === null ? null : entry.href,
      });
  }

  const ciLive = input.ciJobs.filter(liveCi).length;
  const running = working !== null || ciLive > 0;
  const waiting = [...waitingMap.values()];

  const waits = work.waiting.length;
  const waitsWords = `${waits} ${waits === 1 ? "session waits" : "sessions wait"} for you`;

  let runningLine: string;
  if (working) {
    const github =
      ciLive > 0 ? ` ${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.` : "";
    runningLine = `Working now: ${working}.${github}`;
  } else if (ciLive > 0) {
    runningLine = `No AI tool is working. ${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.`;
  } else if (!input.ciRead) {
    runningLine =
      waiting.length > 0
        ? `Nothing is running on your machines. ${input.ciReason ?? "Whether GitHub runs something could not be read."} ${waitsWords}.`
        : `Nothing is running on your machines. ${input.ciReason ?? "Whether GitHub runs something could not be read."}`;
  } else if (waiting.length > 0) {
    runningLine = `Nothing is running anywhere. ${waitsWords}.`;
  } else {
    runningLine = "Nothing is running anywhere.";
  }

  // The builder counts a session as holding a place for a while after it last
  // worked. "Nothing is running" beside a job told "2 of 2 working" was both
  // counts, each without the other.
  if (!working) {
    const holder = input.places?.find((m) => m.online && (m.placesTaken ?? 0) > 0);
    if (holder) {
      const n = holder.placesTaken ?? 0;
      runningLine = [
        `No AI tool is working now, but ${n} ${n === 1 ? "session" : "sessions"} on ${holder.name} still ${n === 1 ? "holds a place" : "hold places"} there.`,
        ciLive > 0 ? `${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.` : null,
        waits > 0 ? `${waitsWords}.` : null,
      ]
        .filter(Boolean)
        .join(" ");
    }
  }
  const starts = work.queued.length;
  if (starts > 0)
    runningLine = `${runningLine} ${starts} ${starts === 1 ? "job waits" : "jobs wait"} to start.`;

  const cap = input.capacity;
  const worksLine = cap
    ? cap.works.length
      ? cap.works
          .map((w) => {
            const left =
              w.left === null ? "share left not read" : `${Math.round(w.left * 100)}% left`;
            return `${w.tool} on ${w.where.join(", ")} · ${left}`;
          })
          .join(". ")
      : cap.toolsRead === false
        ? "AI tools have not been read yet."
        : "No AI tool can start now."
    : "AI tools have not been read yet.";

  const outLine = cap
    ? cap.out.length
      ? cap.out
          .map(
            (o) =>
              `${o.tool} on ${o.where}, ${o.until ? `back ${o.until}` : "return not reported"}`,
          )
          .join(". ")
      : "None out of limit."
    : "Limits have not been read yet.";

  const offLine =
    cap && cap.off.length
      ? `${cap.off.join(", ")} ${cap.off.length === 1 ? "is" : "are"} turned off on purpose.`
      : null;

  const nextLine = cap?.next ?? "Where the next job would go has not been read yet.";

  const outside = [work.working, work.waiting, work.silent, work.idle]
    .flat()
    .filter((e) => e.outside).length;
  const outsideLine =
    outside > 0
      ? `${outside} open ${outside === 1 ? "session was" : "sessions were"} not started by Loki. ${outside === 1 ? "It opens in its" : "They open in their"} own terminal, not here.`
      : null;

  return {
    running,
    runningLine,
    worksLine,
    outLine,
    offLine,
    nextLine,
    waiting,
    outsideLine,
  };
}

/** Last finished check per repository, running ones kept separately. */
/** A result from a month ago says nothing about now. */
const CI_RESULT_MS = 14 * 24 * 60 * 60_000;

export function ciForCompute<
  T extends { repo: string; conclusion: string | null; startedAt: string | null },
>(jobs: readonly T[], now: number = Date.now()): { running: T[]; latest: T[] } {
  const running = jobs
    .filter((j) => !j.conclusion)
    .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  const latestByRepo = new Map<string, T>();
  for (const job of [...jobs].sort((a, b) =>
    (b.startedAt ?? "").localeCompare(a.startedAt ?? ""),
  )) {
    if (!job.conclusion || now - Date.parse(job.startedAt ?? "") > CI_RESULT_MS) continue;
    if (!latestByRepo.has(job.repo)) latestByRepo.set(job.repo, job);
  }
  return { running, latest: [...latestByRepo.values()] };
}

/** Warn at 80% used, as the Compute rebuild asks. */
export const METER_WARN = 0.8;

export function meterTone(used: number | null): "neutral" | "warn" | "bad" {
  if (used === null) return "neutral";
  if (used >= 0.95) return "bad";
  if (used >= METER_WARN) return "warn";
  return "neutral";
}
