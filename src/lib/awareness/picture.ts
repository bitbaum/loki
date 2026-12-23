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
  }>;
  sessions: Array<{
    id: string;
    project: string;
    tool: string | null;
    model: string | null;
    effort: string | null;
    machine: string;
    state: string;
    readAt: string | null;
    title?: string | null;
    folder?: string | null;
    outside?: boolean;
    /** Where it opens in Loki. */
    href?: string | null;
  }>;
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
  waiting: string[];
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

export function idleLine(running: number, waiting: readonly string[]): string {
  if (running > 0) return `${running} ${running === 1 ? "job is" : "jobs are"} running.`;
  if (waiting.length === 0) return "Nothing is running anywhere.";
  return `Nothing is running anywhere. ${waiting.length} ${
    waiting.length === 1 ? "session is" : "sessions are"
  } waiting.`;
}

/**
 * Whether a session is live work. One Loki runs is live while its terminal is
 * open. One started outside Loki has no terminal here, so the index files it
 * with the ended ones even while it runs: its own state says which it is.
 */
export function isLiveWork(s: {
  tab: string | null;
  liveness: string;
  state: string;
  origin: string;
}): boolean {
  if (s.liveness === "live_pty") return true;
  const reported = s.origin === "hook_reported" || s.origin === "machine_reported";
  return !s.tab && reported && s.state !== "done" && s.state !== "failed";
}

export function pictureOf(input: {
  now: Date;
  projects: AwarenessPicture["projects"];
  sessions: AwarenessPicture["sessions"];
  tools: AwarenessPicture["tools"];
  waiting: string[];
}): AwarenessPicture {
  // One that waits for the person's answer is not running: it is the reason
  // nothing is.
  const running = input.sessions.filter((s) => s.state === "working").length;
  return {
    readAt: input.now.toISOString(),
    projects: input.projects,
    sessions: input.sessions,
    tools: input.tools,
    runningAnywhere: running > 0,
    idleLine: idleLine(running, input.waiting),
    waiting: input.waiting,
  };
}
