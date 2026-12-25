// What a machine may clean up and what it must never touch
// (lib/machines/cleanup-plan; redesign PRD 7.4, R12): the safety tests,
// written before anything that removes. Pure; the "trees" are facts as a
// runner would read them.
import assert from "node:assert/strict";
import {
  CLEANUP_DEFAULTS,
  buildCleanupPlan,
  cleanupVerdict,
  confirmCleanup,
  looksKept,
  mayRemoveNow,
  type CleanupCandidate,
  type CleanupRules,
} from "../../src/lib/machines/cleanup-plan";

const now = Date.parse("2026-12-11T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
const rules: CleanupRules = {
  allowedRoots: ["/home/runner/.loki", "/home/runner/.cache"],
  ...CLEANUP_DEFAULTS,
  personalComputer: false,
  lokiFolders: ["/home/runner/.loki"],
};
const worktree = (over: Partial<CleanupCandidate> = {}): CleanupCandidate => ({
  id: "wt-1",
  kind: "worktree",
  path: "/home/runner/.loki/worktrees/loki-1/abc",
  realPath: "/home/runner/.loki/worktrees/loki-1/abc",
  bytes: 400_000_000,
  lastUsedAt: hoursAgo(30),
  uncommitted: false,
  tipOnRemote: true,
  primaryCheckout: false,
  boundToSession: false,
  ...over,
});
const cache = (over: Partial<CleanupCandidate> = {}): CleanupCandidate => ({
  id: "cache-1",
  kind: "cache",
  path: "/home/runner/.cache/pnpm",
  realPath: "/home/runner/.cache/pnpm",
  bytes: 2_000_000_000,
  lastUsedAt: hoursAgo(5),
  boundToSession: false,
  ...over,
});
const podman: CleanupCandidate = {
  id: "box-1",
  kind: "container",
  path: "fc-ws-0123456789abcdef01234567-0a1b2c",
  realPath: "fc-ws-0123456789abcdef01234567-0a1b2c",
  bytes: null,
  lastUsedAt: hoursAgo(30),
  usedByLane: false,
};
const kept = (c: CleanupCandidate, r = rules) => {
  const v = cleanupVerdict(c, r, now);
  assert.equal(v.remove, false, `${c.path} must be kept`);
  return v.remove ? "" : v.why;
};

// What may go: a finished worktree idle for a day, and a cache.
assert.deepEqual(cleanupVerdict(worktree(), rules, now), { remove: true });
assert.deepEqual(cleanupVerdict(cache(), rules, now), { remove: true });
// A stopped lane container and an image no lane uses; never someone else's.
assert.deepEqual(cleanupVerdict(podman, rules, now), { remove: true });
const image = `sha256:${"a".repeat(64)}`;
assert.deepEqual(
  cleanupVerdict({ ...podman, kind: "lane-image", path: image, realPath: image }, rules, now),
  { remove: true },
);
assert.match(kept({ ...podman, path: "postgres", realPath: "postgres" }), /not one of Loki's/);
assert.match(kept({ ...podman, lastUsedAt: hoursAgo(0.2) }), /too recently/);

// --- The four the PRD names: each is skipped even if the server asks.
// 1. Unpushed work: uncommitted changes, or a tip on no remote branch.
assert.match(kept(worktree({ uncommitted: true })), /uncommitted/);
assert.match(kept(worktree({ tipOnRemote: false })), /no remote branch/);
// 2. A running lane: a session is bound to it.
assert.match(kept(worktree({ boundToSession: true })), /session uses it/);
assert.match(kept(cache({ boundToSession: true })), /session uses it/);
// 3. A symlink escape: the path sits under an allowed root, but resolves outside.
assert.match(
  kept(cache({ path: "/home/runner/.cache/link", realPath: "/home/runner/dev/project" })),
  /outside the folders/,
);
assert.match(kept(cache({ realPath: "/home/runner/.cache/../dev" })), /outside the folders/);
assert.match(kept(cache({ realPath: "relative/path" })), /outside the folders/);
assert.match(kept(cache({ realPath: "/home/runner/.cacheX/pnpm" })), /outside the folders/);
// 4. A backup path, anywhere in it, and files that are dumps or archives.
for (const realPath of [
  "/home/runner/.loki/backups/2026-12-10",
  "/home/runner/.loki/worktrees/x/backup/cache",
  "/home/runner/.cache/pgdata",
  "/home/runner/.cache/app/data/files",
  "/home/runner/.loki/nightly.sql",
  "/home/runner/.loki/site.tar.gz",
  "/home/runner/.cache/Volumes/db",
]) {
  assert.match(kept(cache({ path: realPath, realPath })), /backup, a dump, an archive or data/);
  assert.equal(looksKept(realPath), true);
}
assert.equal(looksKept("/home/runner/.cache/pnpm/store"), false);

// --- The rest of "never removed".
assert.match(kept(worktree({ primaryCheckout: true })), /primary checkout/);
assert.match(kept(cache({ lastUsedAt: hoursAgo(0.2) })), /too recently/);
assert.match(kept(worktree({ lastUsedAt: hoursAgo(10) })), /in the last day/);
assert.match(kept({ ...podman, usedByLane: true }), /a lane still uses it/);
// On a person's own computer: only Loki's own folders and what may go by name, whatever the roots allow.
assert.match(
  kept(cache(), { ...rules, personalComputer: true }),
  /not one of the things that may go on a person's own computer/,
);
assert.deepEqual(cleanupVerdict(worktree(), { ...rules, personalComputer: true }, now), {
  remove: true,
});

// There nothing younger than a day goes either, whatever its kind; Loki Cloud
// keeps its hour.
const build = cache({
  kind: "build-output",
  path: "/home/runner/.loki/worktrees/a/.next",
  realPath: "/home/runner/.loki/worktrees/a/.next",
  lastUsedAt: hoursAgo(5),
});
assert.deepEqual(cleanupVerdict(build, rules, now), { remove: true });
assert.match(kept(build, { ...rules, personalComputer: true }), /too recently/);
assert.deepEqual(
  cleanupVerdict({ ...build, lastUsedAt: hoursAgo(25) }, { ...rules, personalComputer: true }, now),
  { remove: true },
);

// --- What is not known is not safe: a missing fact keeps the thing.
assert.match(kept(worktree({ uncommitted: undefined })), /not known/);
assert.match(kept(worktree({ tipOnRemote: undefined })), /no remote branch/);
assert.match(kept(worktree({ primaryCheckout: undefined })), /not known/);
assert.match(kept(cache({ boundToSession: undefined })), /not known/);
assert.match(kept(cache({ lastUsedAt: "sometime" })), /not known/);
assert.match(kept(cache({ bytes: Number.NaN })), /size is not known/);
assert.match(kept({ ...podman, usedByLane: undefined }), /not known/);

// --- The plan: what goes, what stays and why, and the space it frees.
const plan = buildCleanupPlan(
  [
    worktree(),
    cache(),
    worktree({
      id: "wt-2",
      path: "/home/runner/.loki/worktrees/loki-2/def",
      realPath: "/home/runner/.loki/worktrees/loki-2/def",
      uncommitted: true,
    }),
    cache({
      id: "bk",
      path: "/home/runner/.loki/backups/a",
      realPath: "/home/runner/.loki/backups/a",
      bytes: 9_000_000_000,
    }),
  ],
  rules,
  now,
);
assert.deepEqual(
  plan.remove.map((r) => r.id),
  ["wt-1", "cache-1"],
);
assert.equal(plan.bytes, 2_400_000_000);
assert.deepEqual(
  plan.kept.map((k) => [k.path, k.bytes]),
  [
    ["/home/runner/.loki/worktrees/loki-2/def", 400_000_000],
    ["/home/runner/.loki/backups/a", 9_000_000_000], // shown with its size for the owner to decide
  ],
);

// --- The confirm: one plan, fresh, once.
const yes = { plan, confirmedPlanId: plan.id, now: now + 60_000, alreadyConfirmed: [] as string[] };
assert.deepEqual(confirmCleanup(yes), { ok: true, ids: ["wt-1", "cache-1"] });
// A stale plan (older than 15 minutes) is refused.
assert.deepEqual(confirmCleanup({ ...yes, now: now + 16 * 60_000 }), { ok: false, why: "stale" });
// A double confirm is refused.
assert.deepEqual(confirmCleanup({ ...yes, alreadyConfirmed: [plan.id] }), {
  ok: false,
  why: "already confirmed",
});
// A yes to another plan (the list changed since it was shown) is refused.
assert.deepEqual(confirmCleanup({ ...yes, confirmedPlanId: "00000000" }), {
  ok: false,
  why: "another plan",
});
const other = buildCleanupPlan([worktree()], rules, now);
assert.notEqual(other.id, plan.id, "a plan with other contents is another plan");
assert.deepEqual(
  confirmCleanup({
    plan: buildCleanupPlan([], rules, now),
    confirmedPlanId: buildCleanupPlan([], rules, now).id,
    now,
    alreadyConfirmed: [],
  }),
  { ok: false, why: "nothing to remove" },
);

// --- The last check in the runner: even if the server asks.
const confirmedIds = ["wt-1", "cache-1"];
// Something that was not in the confirmed plan is refused whatever it is.
assert.match(
  (mayRemoveNow({ confirmedIds, current: cache({ id: "cache-9" }), rules, now }) as { why: string })
    .why,
  /not in the plan/,
);
// Something in the plan that changed since (a session started using it; work was left in it).
assert.equal(
  mayRemoveNow({ confirmedIds, current: cache({ boundToSession: true }), rules, now }).remove,
  false,
);
assert.equal(
  mayRemoveNow({ confirmedIds, current: worktree({ uncommitted: true }), rules, now }).remove,
  false,
);
// A handle from the plan pointed at another place: judged by where it is now.
assert.equal(
  mayRemoveNow({ confirmedIds, current: cache({ realPath: "/home/runner/dev" }), rules, now })
    .remove,
  false,
);
assert.deepEqual(mayRemoveNow({ confirmedIds, current: cache(), rules, now }), { remove: true });
console.log("cleanup-plan: ok");
