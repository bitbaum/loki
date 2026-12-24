/**
 * The three answers at the top of Compute, from one reading (R75, R94).
 * Sessions, GitHub checks and waiting work are counted here so the page
 * cannot say both "nothing is running" and "37 jobs are running".
 */
import type { CapacitySummary } from "@/lib/compute/capacity";
import { groupSessions, type GroupableSession } from "@/lib/compute/session-groups";

export type PageMachine = {
  id: string;
  name: string;
  online: boolean;
  sessions: readonly GroupableSession[];
  /** Working places taken there, as the builder itself counts them when it
   *  decides whether a new start may begin. */
  placesTaken?: number | null;
};

export type PageCiJob = {
  conclusion: string | null;
  status: string;
};

export type WaitingGroup = {
  name: string;
  count: number;
  why: string;
  href: string;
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
  machines: readonly PageMachine[];
  ciJobs: readonly PageCiJob[];
  ciRead: boolean;
  capacity: CapacitySummary | null;
  outsideCount?: number;
  /** Jobs asked for that no computer has started yet. */
  startsWaiting?: number;
}): ComputePageNow {
  const working: Array<{ name: string; machine: string; tool: string | null }> = [];
  const waitingMap = new Map<string, WaitingGroup>();

  for (const machine of input.machines) {
    if (!machine.online) continue;
    for (const session of groupSessions(machine.sessions)) {
      if (session.state === "working") {
        working.push({
          name: session.count > 1 ? `${session.name} · ${session.count}` : session.name,
          machine: machine.name,
          tool: session.aiTool,
        });
      } else if (session.state === "waiting") {
        const key = `${session.name}|${machine.name}`;
        const prev = waitingMap.get(key);
        if (prev) prev.count += session.count;
        else
          waitingMap.set(key, {
            name: session.name,
            count: session.count,
            why: `Waiting for your answer on ${machine.name}`,
            href: `/terminal?source=${machine.id === "cloud" ? "cloud" : "machine"}&tab=${encodeURIComponent(session.tab)}`,
          });
      }
    }
  }

  const ciLive = input.ciJobs.filter(liveCi).length;
  const running = working.length > 0 || ciLive > 0;
  const waiting = [...waitingMap.values()];

  let runningLine: string;
  if (working.length > 0) {
    const first = working[0]!;
    const on = [first.tool, first.machine].filter(Boolean).join(" on ");
    const more = working.length > 1 ? `, and ${working.length - 1} more` : "";
    const github =
      ciLive > 0 ? ` ${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.` : "";
    runningLine = `${first.name}${on ? ` · ${on}` : ""}${more}.${github}`.replace(/\.\./g, ".");
  } else if (ciLive > 0) {
    runningLine = `No AI tool is working. ${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.`;
  } else if (!input.ciRead) {
    runningLine =
      waiting.length > 0
        ? `Nothing is running on your machines. Whether GitHub runs something could not be read. ${waiting.length} ${waiting.length === 1 ? "session waits" : "sessions wait"}.`
        : "Nothing is running on your machines. Whether GitHub runs something could not be read.";
  } else if (waiting.length > 0) {
    runningLine = `Nothing is running anywhere. ${waiting.length} ${waiting.length === 1 ? "session waits" : "sessions wait"}.`;
  } else {
    runningLine = "Nothing is running anywhere.";
  }

  // The builder counts a session as holding a place for a while after it last
  // worked. "Nothing is running" beside a job told "2 of 2 working" was both
  // counts, each without the other.
  if (working.length === 0) {
    const holder = input.machines.find((m) => m.online && (m.placesTaken ?? 0) > 0);
    if (holder) {
      const n = holder.placesTaken!;
      runningLine = `No AI tool is working now, but ${n} ${n === 1 ? "session" : "sessions"} on ${holder.name} still ${n === 1 ? "holds a place" : "hold places"} there.${ciLive > 0 ? ` ${ciLive} ${ciLive === 1 ? "check runs" : "checks run"} on GitHub.` : ""}`;
    }
  }
  const starts = input.startsWaiting ?? 0;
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

  const outside = input.outsideCount ?? 0;
  const outsideLine =
    outside > 0
      ? `${outside} AI ${outside === 1 ? "tool is" : "tools are"} running that Loki did not start. They are not sessions you can open here.`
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
export function ciForCompute<
  T extends { repo: string; conclusion: string | null; startedAt: string | null },
>(jobs: readonly T[]): { running: T[]; latest: T[] } {
  const running = jobs
    .filter((j) => !j.conclusion)
    .sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  const latestByRepo = new Map<string, T>();
  for (const job of [...jobs].sort((a, b) =>
    (b.startedAt ?? "").localeCompare(a.startedAt ?? ""),
  )) {
    if (!job.conclusion) continue;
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
