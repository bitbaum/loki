/**
 * What a machine may clean up, and what it must never touch (redesign PRD
 * 7.4). Plan, confirm, act, record: this file is the plan and the confirm,
 * as pure rules with their tests written first. **Nothing here removes
 * anything.** The runner that will act re-checks every item with these same
 * rules just before removing it, from facts it reads itself; the browser
 * never sends a path.
 *
 * May be removed (regenerable only): a finished lane's worktree idle for a
 * day or more, package and compile caches, old build output of a project with
 * no running session, a stopped lane image no lane uses. And one thing that
 * is closed, not removed: a browser without a window that a stopped job left
 * running (lib/machines/forgotten).
 *
 * Never removed, whatever asks: backups, dumps, archives, database volumes
 * and data folders; a repository or worktree with uncommitted work or a tip
 * that is on no remote branch; a primary checkout; anything a running or
 * waiting session is bound to; anything younger than the age floor; a path
 * that resolves outside the allowed roots; on a person's own computer,
 * anything but Loki's own folders, the package caches named one by one, and
 * the trash that person filled themselves.
 */
import { FORGOTTEN_AFTER_MS } from "./forgotten";

export type CleanupKind =
  "worktree" | "cache" | "build-output" | "container" | "lane-image" | "trash" | "program";

/** What podman holds: named, not a folder, so no path rule applies to it. */
const IN_PODMAN: readonly CleanupKind[] = ["container", "lane-image"];
const PODMAN_NAME = /^(fc-ws-[0-9a-f]+(-[0-9a-z]+)*|sha256:[0-9a-f]{64})$/;

/** One thing the runner found, with the facts it read about it. */
export type CleanupCandidate = {
  /** The runner's own handle for it. A plan is confirmed by handles, never by paths. */
  id: string;
  kind: CleanupKind;
  /** Where it is, and where that resolves to after following every link. */
  path: string;
  realPath: string;
  /** Null: not measured (what stays for another reason is not measured). */
  bytes: number | null;
  /** When it was last used or changed, ISO. */
  lastUsedAt: string;
  /** For a repository or a worktree. Unknown (undefined) is treated as unsafe. */
  uncommitted?: boolean;
  tipOnRemote?: boolean;
  primaryCheckout?: boolean;
  /** A running or waiting session uses it. */
  boundToSession?: boolean;
  /** For a container or a lane image: it runs, or some lane still uses it. */
  usedByLane?: boolean;
  /** For a program: what started it has ended, and something is connected to it. */
  starterGone?: boolean;
  connected?: boolean;
};

export type CleanupRules = {
  /** Folders cleanup may work under; a path outside all of them is never touched. */
  allowedRoots: readonly string[];
  /** Nothing younger than this is removed. */
  ageFloorMs: number;
  /** A finished worktree must be idle this long. */
  worktreeIdleMs: number;
  /**
   * On a person's own computer only Loki's own folders, and what may go
   * there by name, are in scope, whatever the allowed roots say.
   */
  personalComputer: boolean;
  lokiFolders: readonly string[];
};

export const CLEANUP_DEFAULTS = {
  ageFloorMs: 60 * 60_000,
  worktreeIdleMs: 24 * 3_600_000,
} as const;

/** A plan older than this is not acted on: the machine has moved on since. */
export const CLEANUP_PLAN_FRESH_MS = 15 * 60_000;

/** On the computer a person sits at, a folder left yesterday may still be on
 *  their mind: a day, where Loki Cloud's own folders wait an hour. */
export const PERSONAL_AGE_FLOOR_MS = 24 * 3_600_000;

const ageFloor = (rules: CleanupRules) =>
  rules.personalComputer ? Math.max(rules.ageFloorMs, PERSONAL_AGE_FLOOR_MS) : rules.ageFloorMs;

export type CleanupVerdict = { remove: true } | { remove: false; why: string };

/**
 * Names that mark something a person keeps: a backup, a dump, an archive, a
 * database's files, a data folder. Matched on every part of the resolved
 * path, so a cache inside a backup folder is still a backup.
 */
const KEPT_PART =
  /^(backups?|dumps?|archives?|pgdata|postgres(ql)?|mysql|mariadb|mongo(db)?|redis|volumes?|data|db|databases?)$/i;
const KEPT_FILE = /\.(sql|dump|bak|backup|tar|tgz|gz|zip|7z|xz|zst|sqlite3?|db)$/i;

const parts = (path: string) => path.split("/").filter(Boolean);

function inside(path: string, root: string): boolean {
  const p = parts(path);
  const r = parts(root);
  // A relative path, or one that still climbs, is never "inside".
  if (!path.startsWith("/") || p.includes("..") || r.length === 0) return false;
  return r.every((part, i) => p[i] === part);
}

/** Is it something a person keeps, by what it is called? */
export function looksKept(realPath: string): boolean {
  const all = parts(realPath);
  return all.some((part) => KEPT_PART.test(part)) || KEPT_FILE.test(all.at(-1) ?? "");
}

export function cleanupVerdict(
  c: CleanupCandidate,
  rules: CleanupRules,
  now: number,
): CleanupVerdict {
  const keep = (why: string): CleanupVerdict => ({ remove: false, why });

  if (IN_PODMAN.includes(c.kind)) {
    if (!PODMAN_NAME.test(c.path) || c.realPath !== c.path) return keep("it is not one of Loki's");
    if (c.usedByLane !== false) {
      return keep(c.usedByLane ? "a lane still uses it" : "whether a lane uses it is not known");
    }
    const since = Date.parse(c.lastUsedAt);
    if (!Number.isFinite(since)) return keep("when it was last used is not known");
    if (now - since < ageFloor(rules)) return keep("it was used too recently");
    return { remove: true };
  }

  if (c.kind === "program") {
    if (c.starterGone !== true) return keep("what started it still runs, or that is not known");
    if (c.connected !== false) {
      return keep(c.connected ? "something is connected to it" : "whether it is used is not known");
    }
    const since = Date.parse(c.lastUsedAt);
    if (!Number.isFinite(since)) return keep("when it was last used is not known");
    if (now - since < FORGOTTEN_AFTER_MS) return keep("it was used in the last hour");
    return { remove: true };
  }

  if (looksKept(c.realPath)) return keep("it looks like a backup, a dump, an archive or data");
  // Where it really is. A link that leads out of the allowed folders is
  // judged by where it leads.
  if (!rules.allowedRoots.some((root) => inside(c.realPath, root))) {
    return keep("it resolves outside the folders cleanup may touch");
  }
  if (rules.personalComputer && !rules.lokiFolders.some((root) => inside(c.realPath, root))) {
    return keep("it is not one of the things that may go on a person's own computer");
  }

  if (c.boundToSession !== false) {
    return keep(
      c.boundToSession
        ? "a running or waiting session uses it"
        : "whether a session uses it is not known",
    );
  }
  const used = Date.parse(c.lastUsedAt);
  if (!Number.isFinite(used)) return keep("when it was last used is not known");
  if (now - used < ageFloor(rules)) return keep("it was used too recently");

  if (c.kind === "worktree") {
    if (c.primaryCheckout !== false) return keep("it is a primary checkout, or that is not known");
    if (c.uncommitted !== false) return keep("it has uncommitted work, or that is not known");
    if (c.tipOnRemote !== true) return keep("its newest commit is on no remote branch");
    if (now - used < rules.worktreeIdleMs) return keep("it was used in the last day");
  }
  if (c.bytes === null || !Number.isFinite(c.bytes) || c.bytes < 0) {
    return keep("its size is not known");
  }
  return { remove: true };
}

export type CleanupPlan = {
  /** Changes when the plan's contents change, so a confirm names exactly one plan. */
  id: string;
  /** When the facts were read, ISO. */
  madeAt: string;
  remove: Array<{ id: string; kind: CleanupKind; path: string; bytes: number }>;
  /** What was found and is left alone, with the reason; shown, never hidden. */
  kept: Array<{ path: string; bytes: number | null; why: string }>;
  /** What removing everything in `remove` would free. */
  bytes: number;
  /** The largest folders at home, for the person to judge. Never offered. */
  largest?: Array<{ path: string; bytes: number }>;
};

function planId(madeAt: string, ids: readonly string[]): string {
  // A small stable hash of the time and the handles: not a secret, an identity.
  let h = 2166136261;
  for (const ch of `${madeAt}|${[...ids].sort().join(",")}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function buildCleanupPlan(
  candidates: readonly CleanupCandidate[],
  /** One set of rules, or the rules for each thing: a cache has other roots than a worktree. */
  rules: CleanupRules | ((c: CleanupCandidate) => CleanupRules),
  now: number,
): CleanupPlan {
  const remove: CleanupPlan["remove"] = [];
  const kept: CleanupPlan["kept"] = [];
  for (const c of candidates) {
    const verdict = cleanupVerdict(c, typeof rules === "function" ? rules(c) : rules, now);
    if (verdict.remove) {
      remove.push({ id: c.id, kind: c.kind, path: c.path, bytes: c.bytes ?? 0 });
    } else kept.push({ path: c.path, bytes: c.bytes, why: verdict.why });
  }
  const madeAt = new Date(now).toISOString();
  return {
    id: planId(
      madeAt,
      remove.map((r) => r.id),
    ),
    madeAt,
    remove,
    kept,
    bytes: remove.reduce((n, r) => n + r.bytes, 0),
  };
}

export type CleanupConfirm =
  | { ok: true; ids: string[] }
  | { ok: false; why: "another plan" | "stale" | "already confirmed" | "nothing to remove" };

/**
 * A person's yes to one plan. Refused when it names another plan, when the
 * plan is older than 15 minutes, or when that plan was already confirmed.
 * What comes back is the handles to act on; the runner still re-checks each.
 */
export function confirmCleanup(input: {
  plan: CleanupPlan;
  confirmedPlanId: string;
  now: number;
  alreadyConfirmed: readonly string[];
}): CleanupConfirm {
  if (input.confirmedPlanId !== input.plan.id) return { ok: false, why: "another plan" };
  if (input.alreadyConfirmed.includes(input.plan.id))
    return { ok: false, why: "already confirmed" };
  if (input.now - Date.parse(input.plan.madeAt) > CLEANUP_PLAN_FRESH_MS)
    return { ok: false, why: "stale" };
  if (input.plan.remove.length === 0) return { ok: false, why: "nothing to remove" };
  return { ok: true, ids: input.plan.remove.map((r) => r.id) };
}

/**
 * The last check, in the runner, just before removing one item: the handle
 * must be in the confirmed plan, and the item as it is NOW must still pass.
 * A server that asks for something else is refused here.
 */
export function mayRemoveNow(input: {
  confirmedIds: readonly string[];
  current: CleanupCandidate;
  rules: CleanupRules;
  now: number;
}): CleanupVerdict {
  if (!input.confirmedIds.includes(input.current.id)) {
    return { remove: false, why: "it is not in the plan that was confirmed" };
  }
  return cleanupVerdict(input.current, input.rules, input.now);
}
