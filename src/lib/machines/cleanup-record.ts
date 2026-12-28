/**
 * What one cleanup of a machine did, as its runner recorded it, and the words
 * for it (redesign PRD 7.4, R74). Shared by the runner, which sends it, and
 * the pages, which show it.
 */
import type { CleanupKind } from "./cleanup-plan";

export type CleanupRecord = {
  /** ISO. */
  at: string;
  removed: number;
  /** In the plan, and left alone because it had changed or did not go. */
  left: number;
  /** Free disk after minus before; null when it could not be measured. */
  freedBytes: number | null;
};

const count = (v: unknown) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 1e6 ? v : null;

export function sanitizeCleanupRecord(raw: unknown): CleanupRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const removed = count(r.removed);
  const left = count(r.left);
  if (typeof r.at !== "string" || !Number.isFinite(Date.parse(r.at))) return null;
  if (removed === null || left === null) return null;
  const freed = r.freedBytes;
  return {
    at: new Date(Date.parse(r.at)).toISOString(),
    removed,
    left,
    freedBytes: typeof freed === "number" && Number.isFinite(freed) && freed >= 0 ? freed : null,
  };
}

export function bytesWords(bytes: number): string {
  const gb = bytes / 1024 ** 3;
  if (gb >= 10) return `${Math.round(gb)} GB`;
  if (gb >= 0.95) return `${gb.toFixed(1)} GB`;
  return `${Math.round(bytes / 1024 ** 2)} MB`;
}

/** "Cleaned up 12 things, 8.4 GB freed. 1 was left: it had changed." */
export function cleanupWords(r: CleanupRecord): string {
  const things = `${r.removed} ${r.removed === 1 ? "thing" : "things"}`;
  const freed = r.freedBytes === null ? "" : `, ${bytesWords(r.freedBytes)} freed`;
  const left =
    r.left > 0 ? ` ${r.left} ${r.left === 1 ? "was" : "were"} left: in use, changed or stuck.` : "";
  return r.removed === 0 ? `Nothing was removed.${left}` : `Cleaned up ${things}${freed}.${left}`;
}

export const CLEANUP_KIND_WORDS: Record<CleanupKind, { title: string; why: string }> = {
  worktree: {
    title: "Finished work folders",
    why: "Unused for a day. Everything in them is committed and on GitHub.",
  },
  "build-output": { title: "Old build output", why: "The next build makes it again." },
  cache: { title: "Package caches", why: "Downloaded again when needed." },
  trash: { title: "Trash", why: "What you threw away more than a day ago. It is gone for good." },
  container: { title: "Stopped session containers", why: "The sessions in them have ended." },
  program: {
    title: "Browsers without a window",
    why: "A job that has ended left them running, and nothing has used them for an hour.",
  },
  "lane-image": { title: "Old container images", why: "No session uses them." },
};
