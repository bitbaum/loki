import { NOTHING_RUNNING, restWords, workingWords, type WorkNow } from "@/lib/status/work-now";

/**
 * One live picture per account (R92): projects, sessions, compute and quota.
 * A fact that could not be read is unknown, never guessed. Each fact carries
 * its source and the time it was read.
 */
export type AwarenessFact<T> = {
  value: T | null;
  source: string;
  readAt: string | null;
  unknownWhy: string | null;
};

export type AwarenessPicture = {
  readAt: string;
  projects: Array<{
    key: string;
    done: AwarenessFact<string[]>;
    left: AwarenessFact<string[]>;
    /** Its PRD page, and the next item nothing has started. */
    href?: string | null;
    next?: { id: string; title: string } | null;
    /** Why its plan is unknown, in words a person can read. */
    unread?: string;
  }>;
  /** What works, waits, is queued or went quiet (lib/status/work-now). */
  work: WorkNow;
  tools: Array<{
    id: string;
    machine: string;
    state: string;
    remaining: number | null;
    resetsAt: string | null;
    readAt: string | null;
    source: string;
  }>;
  runningAnywhere: boolean;
  idleLine: string;
};

export function fact<T>(
  value: T | null | undefined,
  source: string,
  readAt: string | null,
  unknownWhy: string,
): AwarenessFact<T> {
  if (value === null || value === undefined) {
    return { value: null, source, readAt, unknownWhy };
  }
  return { value, source, readAt, unknownWhy: null };
}

/** What runs, in one or two sentences; the first is the same on every page. */
export function runningWords(work: WorkNow): string {
  const working = workingWords(work);
  const rest = restWords(work);
  if (!working) return rest ? `${NOTHING_RUNNING} In all, ${rest}.` : NOTHING_RUNNING;
  return `Working now: ${working}.${rest ? ` Besides that, ${rest}.` : ""}`;
}

export function pictureOf(input: {
  now: Date;
  projects: AwarenessPicture["projects"];
  work: WorkNow;
  tools: AwarenessPicture["tools"];
}): AwarenessPicture {
  return {
    readAt: input.now.toISOString(),
    projects: input.projects,
    work: input.work,
    tools: input.tools,
    runningAnywhere: input.work.working.length > 0,
    idleLine: runningWords(input.work),
  };
}
