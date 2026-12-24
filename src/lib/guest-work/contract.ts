/**
 * Work a guest runs on a computer somebody shares with them (R920, R921): what
 * a job may be, the states it goes through, and what the computer and Loki say
 * to each other about it. Pure: the server, the page and the runner read it.
 *
 * A guest job is a command, with or without a public repository. It never
 * carries a secret, because the computer's owner can see all of it. It is its
 * own thing, not a pending command: a pending command is claimed only by the
 * account that queued it, and that rule has no exception.
 */

export const GUEST_JOB_STATES = [
  "waiting", // for the owner's yes
  "queued",
  "running",
  "done",
  "failed",
  "stopped",
  "refused",
] as const;
export type GuestJobState = (typeof GUEST_JOB_STATES)[number];

/** Still to come, or going on now. */
export const OPEN_STATES = ["waiting", "queued", "running"] as const;
export const isOpenJob = (state: string): boolean =>
  (OPEN_STATES as readonly string[]).includes(state);

/** Why a job ended other than by its own exit. The words are in config/guest-work. */
export const GUEST_JOB_REASONS = [
  "exit",
  "time",
  "memory",
  "output",
  "repository",
  "repository-size",
  "seal",
  "lost",
  "share-ended",
  "owner",
  "guest",
  "closed",
] as const;
export type GuestJobReason = (typeof GUEST_JOB_REASONS)[number];

export const GUEST_LIMITS = {
  /** The longest a job may take, and what is left of it after a stop. */
  seconds: 30 * 60,
  /** Characters of output kept; a job that writes more is stopped. */
  outputChars: 512 * 1024,
  /** Characters of output in one report. */
  reportChars: 64 * 1024,
  commandChars: 4_000,
  /** Compressed size of a repository. */
  sourceBytes: 60 * 1024 * 1024,
  pids: 512,
  /** Through the package door, per job. Little goes up: it is for installs. */
  downloadBytes: 1024 * 1024 * 1024,
  uploadBytes: 8 * 1024 * 1024,
  /** Jobs of one guest that may be open on one computer. */
  openPerShare: 5,
  /** Days a finished job and its output are kept. */
  keepDays: 30,
} as const;

/** A claim runs out this long after the last report. The job is then over, and
 *  never started again: nobody knows how far it came. */
export const LEASE_MS = 90_000;
/** Without an answer for this long the computer stops the job by itself: it
 *  can no longer hear that the share ended. Shorter than the lease. */
export const DEAF_MS = 60_000;

/** The code hosts a public repository may come from. */
export const REPO_HOSTS = ["github.com", "gitlab.com", "codeberg.org"] as const;
export type GuestRepo = { host: (typeof REPO_HOSTS)[number]; path: string };

const SEGMENT = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,99}$/;

/** A repository address as a person writes it, or null when it is not one we
 *  fetch. No user name, no port, no query: nothing that carries a password. */
export function parseGuestRepo(raw: string): GuestRepo | null {
  const text = raw.trim().replace(/^https:\/\//i, "");
  if (/[^A-Za-z0-9._/-]/.test(text)) return null;
  const [host, ...rest] = text.replace(/\/+$/, "").split("/");
  const known = REPO_HOSTS.find((h) => h === host?.toLowerCase());
  if (!known) return null;
  const last = rest.length - 1;
  const parts = rest.map((p, i) => (i === last ? p.replace(/\.git$/i, "") : p));
  // Only GitLab has groups inside groups.
  if (parts.length < 2 || parts.length > (known === "gitlab.com" ? 6 : 2)) return null;
  if (!parts.every((p) => SEGMENT.test(p) && !p.includes(".."))) return null;
  return { host: known, path: parts.join("/") };
}

export const repoAddress = (r: GuestRepo): string => `https://${r.host}/${r.path}`;

/** A branch, tag or commit, in the letters those three hosts take in an address. */
export function isGuestRef(ref: string): boolean {
  return (
    /^[A-Za-z0-9_][A-Za-z0-9._/-]{0,199}$/.test(ref) &&
    !ref.includes("..") &&
    !ref.includes("//") &&
    !ref.endsWith("/")
  );
}

/** Where the files of a repository at one point come as one archive. Read
 *  without git on the owner's side: no hook, submodule or setting can run. */
export function archiveUrl(repo: GuestRepo, ref: string | null): string {
  const at = ref ?? "HEAD";
  switch (repo.host) {
    case "github.com":
      return `https://codeload.github.com/${repo.path}/tar.gz/${at}`;
    case "gitlab.com":
      return `https://gitlab.com/${repo.path}/-/archive/${at}/source.tar.gz`;
    case "codeberg.org":
      return `https://codeberg.org/${repo.path}/archive/${at}.tar.gz`;
  }
}

/** Why a computer cannot take guest work. */
export const SEAL_REASONS = [
  "no-tool", // neither Podman nor Docker
  "tool-off", // there, and does not answer
  "download", // the sealed room could not be downloaded
  "disk", // no room for it
  "memory", // too small a computer
  "check", // a check of the seal did not pass
  "system", // not Linux
] as const;
export type SealReason = (typeof SEAL_REASONS)[number];

/** What a computer says about its own seal, after testing it. */
export type SealReport = {
  ready: boolean;
  /** The question this answers: `check` of the server's reply. */
  check: number;
  why?: SealReason;
  /** The checks that did not pass, by id. */
  failed?: string[];
  tool?: "podman" | "docker";
  /** Package installs work through the door. */
  packages?: boolean;
  /** Checks passed. */
  passed?: number;
  at: string;
};

/** A runner asks every few seconds while the owner has guests on. */
export type RunnerAsk = {
  computer: string;
  seal: SealReport | null;
  /** Nobody uses the computer now, as far as it can prove. */
  idle: boolean;
  /** Free to take a job: none runs, and there is memory for one. */
  free: boolean;
};

export type RunnerJob = {
  id: string;
  lease: string;
  command: string;
  repo: string | null;
  ref: string | null;
};

export type RunnerAnswer = {
  /** Changes when the owner switches guests on or asks for a new check; null is off. */
  check: number | null;
  nextMs: number;
  job: RunnerJob | null;
};

export type JobReport = {
  computer: string;
  lease: string;
  /** Length of the output already accepted, as this side counts it. */
  from: number;
  text: string;
  end?: { state: "done" | "failed" | "stopped"; exitCode: number | null; reason: GuestJobReason };
};

export type JobReportAnswer = { stop: boolean; have: number };
