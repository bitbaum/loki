/**
 * The heavy-step lock says who holds it, and a lock nobody holds is taken
 * over instead of being waited on (DLE-11 item 7, 25). Also: the pre-push
 * hook's scope, cache and audited override.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { heavyLockIsStale, parseHeavyLockOwner } from "../../src/lib/heavy-lock";
import {
  descendantsOf,
  readHeavyLock,
  sessionLiveness,
} from "../../desktop/src/main/session-liveness";
import { LANE_RULES_FILE, laneRulesNote } from "../../src/lib/agent-execution/worktree-workspace";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const dir = mkdtempSync(join(tmpdir(), "loki-heavy-lock-"));
const times = {
  since: new Date("2026-12-05T17:00:00Z"),
  heartbeatAt: new Date("2026-12-05T17:05:00Z"),
};

check("the owner record is read in both spellings", () => {
  const o = parseHeavyLockOwner(
    "tab=Heidi~8ff7d94e pid=7422 at=2026-12-05T17:01:00Z what=pre-push app bundle\n",
    times,
  );
  assert.deepEqual(o, {
    tab: "Heidi~8ff7d94e",
    pid: 7422,
    what: "pre-push app bundle",
    since: "2026-12-05T17:01:00.000Z",
    heartbeatAt: "2026-12-05T17:05:00.000Z",
  });
  // What lanes wrote by hand before the script existed.
  const free = parseHeavyLockOwner("Heidi DHE-22 pid 2000", times);
  assert.equal(free.tab, "Heidi");
  assert.equal(free.pid, 2000);
  assert.equal(parseHeavyLockOwner("", times).tab, null);
});

check("stale: holder gone and quiet for ten minutes; a live holder never is", () => {
  const o = parseHeavyLockOwner("tab=a pid=1", times);
  const beat = Date.parse(o.heartbeatAt);
  assert.equal(heavyLockIsStale(o, true, beat + 3_600_000), false);
  assert.equal(heavyLockIsStale(o, false, beat + 9 * 60_000), false);
  assert.equal(heavyLockIsStale(o, false, beat + 11 * 60_000), true);
  // Liveness unknown (another sandbox): twice the window.
  assert.equal(heavyLockIsStale(o, null, beat + 11 * 60_000), false);
  assert.equal(heavyLockIsStale(o, null, beat + 21 * 60_000), true);
});

check("a session's liveness: what it still runs, and whether it holds the lock", () => {
  const parents = new Map([
    [100, 1],
    [101, 100],
    [102, 101],
    [200, 1],
  ]);
  assert.deepEqual(descendantsOf(100, parents).sort(), [101, 102]);
  const home = join(dir, "home");
  mkdirSync(join(home, ".loki", "heavy-step.lock"), { recursive: true });
  writeFileSync(
    join(home, ".loki", "heavy-step.lock", "owner"),
    "tab=Heidi~8ff7d94e pid=102 at=2026-12-05T17:01:00Z what=tsc\n",
  );
  const lock = readHeavyLock(home);
  assert.equal(lock?.tab, "Heidi~8ff7d94e");
  assert.deepEqual(sessionLiveness("heidi~8ff7d94e", 100, parents, lock), {
    children: 2,
    heavyLockSince: "2026-12-05T17:01:00.000Z",
  });
  // Another session: its own children, not the lock.
  assert.deepEqual(sessionLiveness("kivvi", 200, parents, lock), { children: 0 });
  // A sealed session (pid unseen) reports nothing it cannot know.
  assert.deepEqual(sessionLiveness("kivvi", 0, parents, null), {});
  assert.equal(readHeavyLock(join(dir, "nobody")), null);
});

const script = (lock: string, env: Record<string, string>, ...args: string[]) =>
  spawnSync("sh", ["scripts/heavy-step.sh", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      LOKI_HEAVY_LOCK: lock,
      LOKI_TAB: "test-lane",
      LOKI_HEAVY_MIN_FREE_MB: "0",
      ...env,
    },
  });

check("heavy-step.sh records its owner, runs the command, and releases", () => {
  const lock = join(dir, "a", "heavy-step.lock");
  const out = script(lock, {}, "probe", "--", "sh", "-c", `cat "${lock}/owner"; exit 7`);
  assert.equal(out.status, 7, "the command's own exit status comes back");
  assert.match(out.stdout, /^tab=test-lane pid=\d+ at=\S+ what=probe$/m);
  assert.equal(existsSync(lock), false, "released");
  assert.match(
    readFileSync(join(dir, "a", "heavy-step.log"), "utf8"),
    /lock taken \(probe\)[\s\S]*lock released/,
  );
});

check("a lock whose holder is gone is taken over, and the log says so", () => {
  const lock = join(dir, "b", "heavy-step.lock");
  mkdirSync(lock, { recursive: true });
  writeFileSync(
    join(lock, "owner"),
    "tab=dead-lane pid=999999 at=2026-12-05T10:00:00Z what=verify\n",
  );
  const old = new Date(Date.now() - 3 * 3600_000);
  utimesSync(join(lock, "owner"), old, old);
  const out = script(lock, { LOKI_HEAVY_LOCK_STALE_S: "60" }, "after", "--", "echo", "ran");
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /holder is gone[\s\S]*ran/);
  assert.match(
    readFileSync(join(dir, "b", "heavy-step.log"), "utf8"),
    /stale lock taken over \(was: tab=dead-lane/,
  );
  assert.equal(existsSync(lock), false);
});

check(
  "the hook: same-branch scope, green cache, lock, and an audited override (no --no-verify hint)",
  () => {
    const hook = readFileSync(".husky/pre-push", "utf8");
    assert.match(hook, /_remote_tip="\$_rsha"/, "the remote tip of the pushed branch is the base");
    assert.match(hook, /merge-base --is-ancestor "\$_remote_tip" HEAD/);
    assert.match(hook, /is_green app[\s\S]*mark_green app/);
    assert.match(hook, /git rev-parse 'HEAD\^\{tree\}'/);
    assert.match(hook, /scripts\/heavy-step\.sh "pre-push \$_what"/);
    assert.match(
      hook,
      /\$\(date \+%s\) - _start - \$\(_waited\)/,
      "waits are taken off the watchdog",
    );
    assert.match(hook, /LOKI_PREPUSH_OVERRIDE/);
    const hint = hook.split("\n").filter((l) => /echo/.test(l) && /--no-verify/.test(l));
    assert.deepEqual(hint, [], "the hook no longer tells anyone to push --no-verify");
  },
);

check("the override is refused without a reason, and recorded with one", () => {
  // The hook's own override block, run alone.
  const hook = readFileSync(".husky/pre-push", "utf8");
  const start = hook.indexOf('if [ -n "${LOKI_PREPUSH_OVERRIDE:-}" ]; then');
  const block = hook.slice(start, hook.indexOf("\nfi\n", start) + 4);
  const audit = join(dir, "overrides.log");
  const runBlock = (reason: string) =>
    spawnSync("sh", ["-c", `_app=1; _ops=; _register=;\n${block}\necho fell-through`], {
      encoding: "utf8",
      env: {
        ...process.env,
        LOKI_PREPUSH_OVERRIDE: reason,
        LOKI_PREPUSH_AUDIT_LOG: audit,
        LOKI_TAB: "test-lane",
      },
    });
  const short = runBlock("because");
  assert.equal(short.status, 1);
  assert.equal(existsSync(audit), false);
  const ok = runBlock("box at load 30; verified on CI run 4711");
  assert.equal(ok.status, 0, ok.stderr);
  assert.doesNotMatch(ok.stdout, /fell-through/);
  assert.match(
    readFileSync(audit, "utf8"),
    /^\S+ branch=\S+ head=\S+ by=.* tab=test-lane skipped=app:1,ops:0,register:0 why=box at load 30; verified on CI run 4711$/m,
  );
});

check("a repository's standing lane rules are pointed at, once, when it has them", () => {
  assert.match(laneRulesNote(process.cwd()) ?? "", /\.loki\/lane-rules\.md/);
  assert.equal(laneRulesNote(dir), null);
  const rules = readFileSync(LANE_RULES_FILE, "utf8");
  for (const must of [
    /heavy-step\.sh/,
    /merge origin\/main/,
    /Never force-push/,
    /--no-verify/,
    /max-old-space-size/,
    /\/model/,
  ])
    assert.match(rules, must);
});

check("a lock taken by hand keeps no heartbeat, so it is not taken over on one", () => {
  const lock = join(dir, "c", "heavy-step.lock");
  mkdirSync(lock, { recursive: true });
  writeFileSync(join(lock, "owner"), "Heidi~8ff7d94e DHE-21 PR1 final verify\n");
  const old = new Date(Date.now() - 40 * 60_000);
  utimesSync(join(lock, "owner"), old, old);
  // 40 minutes old, stale window 60 s: a script-written lock would be taken.
  const out = spawnSync("timeout", ["3", "sh", "scripts/heavy-step.sh", "x", "--", "echo", "ran"], {
    encoding: "utf8",
    env: {
      ...process.env,
      LOKI_HEAVY_LOCK: lock,
      LOKI_HEAVY_LOCK_STALE_S: "60",
      LOKI_HEAVY_MIN_FREE_MB: "0",
    },
  });
  assert.notEqual(out.status, 0, "still waiting when the test stops it");
  assert.doesNotMatch(out.stdout, /ran/);
  assert.equal(
    readFileSync(join(lock, "owner"), "utf8"),
    "Heidi~8ff7d94e DHE-21 PR1 final verify\n",
  );
});

check("a lock released while it is looked at is free, not stale: nobody's lock is taken", () => {
  // A lane that takes the lock once per test group: held, released, taken
  // again at once. On 2026-12-05 21:42 UTC the script failed its mkdir, the
  // lane released, the script read the missing lock's age as "since 1970",
  // called it stale, and removed the lock the lane had just taken again.
  // Replayed exactly: a `stat` that releases the lock the moment the script
  // looks at it, and takes it again right after the look.
  const base = join(dir, "d");
  const lock = join(base, "heavy-step.lock");
  const bin = join(base, "bin");
  mkdirSync(lock, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(lock, "owner"), "Heidi~99b320a4 one test group\n");
  const realStat = spawnSync("sh", ["-c", "command -v stat"], { encoding: "utf8" }).stdout.trim();
  writeFileSync(
    join(bin, "stat"),
    `#!/bin/sh
n=$(( $(cat "$BASE/looks" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$BASE/looks"
[ "$n" -eq 1 ] && rm -rf "$LOCK"
"${realStat}" "$@"; rc=$?
if [ "$n" -eq 2 ]; then
  mkdir "$LOCK" && echo "Heidi~99b320a4 next test group" > "$LOCK/owner"
  ( sleep 1
    if grep -q "^Heidi" "$LOCK/owner" 2>/dev/null; then rm -rf "$LOCK"; else echo stolen > "$BASE/stolen"; fi
  ) </dev/null >/dev/null 2>&1 &
fi
exit $rc
`,
    { mode: 0o755 },
  );
  const out = spawnSync("sh", ["scripts/heavy-step.sh", "verify", "--", "echo", "ran"], {
    encoding: "utf8",
    timeout: 30_000,
    env: {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      BASE: base,
      LOCK: lock,
      LOKI_TAB: "test-lane",
      LOKI_HEAVY_LOCK: lock,
      LOKI_HEAVY_MIN_FREE_MB: "0",
      LOKI_HEAVY_WAIT_STEP_S: "0.2",
    },
  });
  assert.equal(out.status, 0, out.stderr);
  assert.match(out.stdout, /waiting for Heidi~99b320a4[\s\S]*ran/, "it waited its turn");
  const log = readFileSync(join(base, "heavy-step.log"), "utf8");
  assert.doesNotMatch(log, /stale lock taken over/, "a lock that is gone is free, not stale");
  assert.equal(existsSync(join(base, "stolen")), false, "the lane's new lock was left alone");
  assert.equal(existsSync(lock), false);
});

rmSync(dir, { recursive: true, force: true });
console.log(`heavy-lock: ${n} checks ok`);
