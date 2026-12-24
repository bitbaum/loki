/**
 * The analyzer's records (docs/architecture/compute-many-machines.md, 3b;
 * PRD compute-continuity R925). One change is one pull request with every run
 * a code host started for it, before the merge and after. Every figure the
 * analyzer prints is a difference between two timestamps in these records;
 * a timestamp that is not there stays null and is never filled in.
 */
export type Step = { name: string; seconds: number | null; failed: boolean };

export type Job = {
  name: string;
  conclusion: string | null;
  /** When the job was created, so started minus this is the wait for a machine. */
  queuedAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  steps: Step[];
};

export type Run = {
  id: number;
  workflow: string;
  sha: string;
  /** success, failure, cancelled, skipped; null while it runs. */
  conclusion: string | null;
  startedAt: string;
  endedAt: string | null;
  /** Above 1 when someone started the same run again without a new commit. */
  attempt: number;
  url: string;
  /** Read only for the runs the findings need to name a job or a step. */
  jobs?: Job[];
};

export type Change = {
  number: number;
  title: string;
  url: string;
  openedAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  /** Runs on the pull request, oldest first. */
  before: Run[];
  /** Runs on the merge commit, oldest first. */
  after: Run[];
};

export type ChangeRef = { number: number; title: string; url: string };

export type Finding = {
  id:
    | "failed-after-merge"
    | "superseded"
    | "repeat-failure"
    | "failed-before-pass"
    | "restarted"
    | "many-merges"
    | "closed-unmerged"
    | "queue"
    | "where-time-goes"
    // From Loki's own run ledger (waits.ts), not from the code host.
    | "sessions-starting"
    | "sessions-asking"
    | "sessions-limit"
    | "sessions-stopped"
    | "sessions-quiet";
  /** Measured time this cost, in seconds; null when the records give a count but no time. */
  lostSeconds: number | null;
  headline: string;
  detail: string;
  fix: string;
  changes: ChangeRef[];
};

export type Report = {
  repo: string;
  /** A public repository's runs cost nothing on the code host; a private one's are metered. */
  isPrivate: boolean | null;
  from: string;
  to: string;
  numbers: {
    opened: number;
    merged: number;
    closedUnmerged: number;
    stillOpen: number;
    medianOpenToMergeSeconds: number | null;
    runs: number;
    runSeconds: number;
    thrownAwaySeconds: number;
  };
  findings: Finding[];
  /** What this report does not cover, said in words. */
  notMeasured: string[];
};
