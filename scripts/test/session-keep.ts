/**
 * Loki never closes, by itself, a session that is at work or holds work
 * nobody else has (DLE-11 item 27).
 *
 * On 2026-12-05 a lane with 144 uncommitted files was closed while it waited
 * for another lane's verify to release the heavy-step lock: it printed
 * nothing, so its run was closed as "gone quiet", and the run's close took
 * the session with it. Four places close a session without a person asking;
 * all four now ask one rule first.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFERRED_CLOSE_QUIET_MS,
  SESSION_KEEP_LINE,
  SESSION_KEEP_REASONS,
  deferredClosesDue,
  sessionKeepReason,
} from "../../src/lib/session-keep";
import { HEAVY_LOCK_WAIT_FRESH_MS, parseHeavyLockOwner } from "../../src/lib/heavy-lock";
import {
  readHeavyLock,
  readHeavyLockWaiters,
  sessionLiveness,
} from "../../desktop/src/main/session-liveness";
import {
  forgetSessionFolderWork,
  sessionFolderWork,
  sessionKeep,
} from "../../desktop/src/main/session-work";
import { isSessionWorktree, worktreeWork } from "../../src/lib/agent-execution/worktree-workspace";
import { oneOffClosePayload } from "../../src/lib/orchestration/one-off-close";
import { validateCommand } from "../../desktop/src/main/command-validator";
import { sessionToPark, PARK_MIN_IDLE_MS } from "../../src/lib/agent-session-limit";
import {
  RUN_BUSY,
  RUN_PROGRESS_BEAT_MS,
  isRunBusy,
  isWorkingBeat,
  shouldBeat,
} from "../../src/lib/run-progress";
import { buildSessionIndex, longestIdleSession } from "../../src/lib/session-index";
import { sanitizePaneSessionFacts } from "../../src/db/schema/runtime-snapshots";
import {
  SESSION_COMMAND_MAX_MS,
  SESSION_WATCH_FRESH_MS,
  SESSION_WATCH_SCRIPT,
  parseSessionCommands,
  sessionCommandRunning,
  sessionWatchPrefix,
} from "../../src/lib/session-watch";
import { commandGuardFiles, commandGuardPrefix } from "../../src/lib/command-guard";
import { readSessionCommands, sessionWatchFile } from "../../desktop/src/main/session-work";

let n = 0;
const check = async (name: string, fn: () => void | Promise<void>) => {
  await fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const dir = mkdtempSync(join(tmpdir(), "loki-session-keep-"));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Git fixtures must not inherit a hook's repository (scripts/test-unit.ts).
const gitEnv = { ...process.env };
for (const k of Object.keys(gitEnv)) if (k.startsWith("GIT_")) delete gitEnv[k];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf8",
    env: {
      ...gitEnv,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@example.test",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@example.test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

async function main() {
  await check("the rule: at the lock, or holding work, is kept; nothing else is", () => {
    assert.equal(sessionKeepReason({}), null);
    assert.equal(sessionKeepReason({ uncommitted: 0, unpushed: 0 }), null);
    assert.equal(sessionKeepReason({ waitingForLock: true }), "lock-wait");
    assert.equal(sessionKeepReason({ holdsLock: true, waitingForLock: true }), "lock-held");
    assert.equal(sessionKeepReason({ uncommitted: 144 }), "uncommitted");
    assert.equal(sessionKeepReason({ unpushed: 2 }), "unpushed");
    // At work outranks holding work: it is the reason that will pass first.
    assert.equal(sessionKeepReason({ waitingForLock: true, uncommitted: 144 }), "lock-wait");
    for (const r of SESSION_KEEP_REASONS) assert.ok(SESSION_KEEP_LINE[r].length > 10);
  });

  await check("a close that was put off happens once the session is free and quiet", () => {
    const now = Date.parse("2026-12-05T20:00:00Z");
    const quiet = now - DEFERRED_CLOSE_QUIET_MS - 1;
    assert.deepEqual(
      deferredClosesDue({
        now,
        deferred: [
          { tab: "still-waiting", keep: "lock-wait", lastActivityAt: quiet },
          { tab: "still-dirty", keep: "uncommitted", lastActivityAt: quiet },
          { tab: "free-but-printing", keep: null, lastActivityAt: now - 60_000 },
          { tab: "free-and-quiet", keep: null, lastActivityAt: quiet },
          { tab: "unknown-activity", keep: null },
        ],
      }),
      ["free-and-quiet"],
    );
  });

  const home = join(dir, "home");
  const lock = join(home, ".loki", "heavy-step.lock");
  const waiting = join(home, ".loki", "heavy-step.waiting");

  await check("heavy-step.sh says it is waiting, and stops saying so when it runs", async () => {
    mkdirSync(lock, { recursive: true });
    // Held by a process that is alive (this test), so it is not taken over.
    writeFileSync(
      join(lock, "owner"),
      `tab=Heidi~8ff7d94e pid=${process.pid} at=2026-12-05T19:00:00Z what=full suite\n`,
    );
    const marker = join(dir, "ran");
    const child = spawn(
      "sh",
      ["scripts/heavy-step.sh", "tsc", "--", "sh", "-c", `ls "${waiting}" > "${marker}"`],
      {
        env: {
          ...process.env,
          LOKI_HEAVY_LOCK: lock,
          LOKI_TAB: "loki~f12a2a6c",
          LOKI_HEAVY_MIN_FREE_MB: "0",
          LOKI_HEAVY_WAIT_STEP_S: "1",
        },
        stdio: "ignore",
      },
    );
    const done = new Promise<number | null>((resolve) => child.on("exit", resolve));
    let seen: string[] = [];
    for (let i = 0; i < 100 && seen.length === 0; i++) {
      await sleep(100);
      seen = existsSync(waiting) ? readdirSync(waiting) : [];
    }
    assert.equal(seen.length, 1, "one waiter record while it waits");
    assert.match(seen[0], /^loki~f12a2a6c\.\d+$/);
    assert.match(
      readFileSync(join(waiting, seen[0]), "utf8"),
      /^tab=loki~f12a2a6c pid=\d+ at=\S+ what=tsc$/m,
    );
    const waiters = readHeavyLockWaiters(home);
    assert.equal(waiters.length, 1);
    assert.equal(waiters[0].tab, "loki~f12a2a6c");
    assert.equal(waiters[0].what, "tsc");
    // The other lane finishes.
    rmSync(join(lock, "owner"));
    rmSync(lock, { recursive: true });
    assert.equal(await done, 0);
    assert.equal(readFileSync(marker, "utf8").trim(), "", "no waiter record while it runs");
    assert.deepEqual(readdirSync(waiting), []);
    assert.equal(existsSync(lock), false, "and the lock is released");
  });

  await check("a waiter record nobody touches any more is not a waiter", () => {
    mkdirSync(waiting, { recursive: true });
    const file = join(waiting, "dead~00000000.4242");
    writeFileSync(file, "tab=dead~00000000 pid=4242 at=2026-12-05T19:00:00Z what=tsc\n");
    const now = Date.now();
    assert.equal(readHeavyLockWaiters(home, now).length, 1);
    const old = new Date(now - HEAVY_LOCK_WAIT_FRESH_MS - 1000);
    utimesSync(file, old, old);
    assert.deepEqual(readHeavyLockWaiters(home, now), []);
    rmSync(file);
    assert.deepEqual(readHeavyLockWaiters(join(dir, "nobody")), []);
  });

  await check("a session's liveness says it waits, under either spelling of its tab", () => {
    const times = { since: new Date(), heartbeatAt: new Date() };
    const waiter = parseHeavyLockOwner(
      "tab=loki-f12a2a6c pid=900 at=2026-12-05T19:06:00Z what=commit lint",
      times,
    );
    // heavy-step.sh named it after its work folder; the tab is loki~f12a2a6c.
    assert.deepEqual(sessionLiveness("loki~f12a2a6c", 0, new Map(), null, [waiter]), {
      heavyLockWaitSince: "2026-12-05T19:06:00.000Z",
    });
    assert.deepEqual(sessionLiveness("loki", 0, new Map(), null, [waiter]), {});
    assert.deepEqual(sessionLiveness("loki~aaaaaaaa", 0, new Map(), null, [waiter]), {});
    // Holding the lock is not waiting for it.
    const owner = parseHeavyLockOwner("tab=loki~f12a2a6c pid=900 what=tsc", times);
    const live = sessionLiveness("loki~f12a2a6c", 0, new Map(), owner, [waiter]);
    assert.ok(live.heavyLockSince);
    assert.equal(live.heavyLockWaitSince, undefined);
  });

  const worktrees = join(dir, "worktrees");
  const origin = join(dir, "origin.git");
  const lane = join(worktrees, "loki-f12a2a6c", "f12a2a6c");

  await check("a work folder's work: uncommitted paths, and commits no remote has", () => {
    mkdirSync(origin, { recursive: true });
    git(origin, "init", "-q", "--bare");
    mkdirSync(lane, { recursive: true });
    git(lane, "init", "-q");
    git(lane, "remote", "add", "origin", origin);
    writeFileSync(join(lane, "a.txt"), "one\n");
    git(lane, "add", "a.txt");
    git(lane, "commit", "-q", "-m", "one");
    git(lane, "push", "-q", "origin", "HEAD:refs/heads/main");
    git(lane, "fetch", "-q", "origin");
    assert.deepEqual(worktreeWork(lane), { uncommitted: 0, unpushed: 0 });

    writeFileSync(join(lane, "a.txt"), "two\n");
    writeFileSync(join(lane, "new.txt"), "new\n");
    assert.deepEqual(worktreeWork(lane), { uncommitted: 2, unpushed: 0 });

    git(lane, "add", "-A");
    git(lane, "commit", "-q", "-m", "two");
    assert.deepEqual(worktreeWork(lane), { uncommitted: 0, unpushed: 1 });

    git(lane, "push", "-q", "origin", "HEAD:refs/heads/lane");
    git(lane, "fetch", "-q", "origin");
    assert.deepEqual(worktreeWork(lane), { uncommitted: 0, unpushed: 0 });

    // The folder links Loki made itself are not work.
    mkdirSync(join(dir, "shared-node-modules"));
    execFileSync("ln", ["-s", join(dir, "shared-node-modules"), join(lane, "node_modules")]);
    assert.deepEqual(worktreeWork(lane), { uncommitted: 0, unpushed: 0 });

    // No remote at all (a preview folder): nowhere to push, so nothing unpushed.
    const preview = join(dir, "preview");
    mkdirSync(preview);
    git(preview, "init", "-q");
    writeFileSync(join(preview, "index.html"), "<p>hi</p>\n");
    git(preview, "add", "-A");
    git(preview, "commit", "-q", "-m", "page");
    assert.deepEqual(worktreeWork(preview), { uncommitted: 0, unpushed: 0 });

    // Git cannot say: unknown, never "clean".
    assert.equal(worktreeWork(join(dir, "not-a-repo-at-all")), null);
  });

  await check("only a session's own work folder is asked; a shared checkout is not", () => {
    assert.equal(isSessionWorktree(lane, worktrees), true);
    assert.equal(isSessionWorktree(worktrees, worktrees), false);
    assert.equal(isSessionWorktree(join(dir, "dev", "loki"), worktrees), false);
    assert.equal(isSessionWorktree(join(worktrees, "..", "dev", "loki"), worktrees), false);
    let asked = 0;
    const read = (d: string) => {
      asked++;
      return worktreeWork(d);
    };
    forgetSessionFolderWork();
    assert.equal(
      sessionFolderWork(join(dir, "dev", "loki"), { worktreesRoot: worktrees, read }),
      null,
    );
    assert.equal(asked, 0);
    assert.equal(sessionFolderWork(null, { worktreesRoot: worktrees, read }), null);
    // Asked once a minute at most: git status on a large checkout is slow.
    const now = Date.now();
    sessionFolderWork(lane, { worktreesRoot: worktrees, read, now });
    sessionFolderWork(lane, { worktreesRoot: worktrees, read, now: now + 30_000 });
    assert.equal(asked, 1);
    sessionFolderWork(lane, { worktreesRoot: worktrees, read, now: now + 61_000 });
    assert.equal(asked, 2);
  });

  await check("the builder's answer for one session: the incident, replayed", () => {
    const times = { since: new Date(), heartbeatAt: new Date() };
    const base = { tab: "loki~f12a2a6c", dir: lane, worktreesRoot: worktrees };
    forgetSessionFolderWork();
    // Clean and pushed, nobody at the lock: Loki may close it.
    assert.equal(sessionKeep({ ...base, lock: null, waiters: [] }), null);
    // Waiting for another lane's verify, with work on disk.
    writeFileSync(join(lane, "wip.txt"), "wip\n");
    forgetSessionFolderWork();
    const other = parseHeavyLockOwner("tab=Heidi~8ff7d94e pid=697 what=full suite", times);
    const me = parseHeavyLockOwner("tab=loki~f12a2a6c pid=900 what=commit lint", times);
    assert.equal(sessionKeep({ ...base, lock: other, waiters: [me] }), "lock-wait");
    // The wait ends; the work is still not committed.
    assert.equal(sessionKeep({ ...base, lock: null, waiters: [] }), "uncommitted");
    // The cheap read (heartbeat, run beat) asks the lock only, never git.
    assert.equal(sessionKeep({ ...base, lock: null, waiters: [], withWork: false }), null);
    assert.equal(sessionKeep({ ...base, lock: me, waiters: [], withWork: false }), "lock-held");
    // Committed, not pushed.
    git(lane, "add", "-A");
    git(lane, "commit", "-q", "-m", "wip");
    forgetSessionFolderWork();
    assert.equal(sessionKeep({ ...base, lock: null, waiters: [] }), "unpushed");
    git(lane, "push", "-q", "origin", "HEAD:refs/heads/lane");
    git(lane, "fetch", "-q", "origin");
    forgetSessionFolderWork();
    assert.equal(sessionKeep({ ...base, lock: null, waiters: [] }), null);
    assert.equal(readHeavyLock(join(dir, "nobody")), null);
  });

  await check("Loki's own close says so; a person's does not", () => {
    assert.deepEqual(oneOffClosePayload("Heidi~8ff7d94e", "cloud"), {
      tab: "Heidi~8ff7d94e",
      auto: true,
      channel: "cloud",
    });
    assert.deepEqual(oneOffClosePayload("Heidi~8ff7d94e", undefined), {
      tab: "Heidi~8ff7d94e",
      auto: true,
    });
    const auto = validateCommand({
      id: "c1",
      type: "close_tab",
      payload: oneOffClosePayload("Heidi~8ff7d94e", "cloud"),
    });
    assert.ok(auto.ok && auto.command.type === "close_tab" && auto.command.payload.auto === true);
    const person = validateCommand({ id: "c2", type: "close_tab", payload: { tab: "Heidi" } });
    assert.ok(person.ok && person.command.type === "close_tab");
    assert.equal("auto" in person.command.payload, false);
    // Only `true` is Loki's own close.
    const odd = validateCommand({
      id: "c3",
      type: "close_tab",
      payload: { tab: "x", auto: "yes" },
    });
    assert.ok(odd.ok && odd.command.type === "close_tab" && !("auto" in odd.command.payload));
    for (const route of [
      "src/app/api/control/close-tab/route.ts",
      "src/app/api/shell/close/route.ts",
    ])
      assert.doesNotMatch(readFileSync(route, "utf8"), /\bauto\b/, `${route} is a person's close`);
  });

  await check("every close Loki makes by itself goes through the rule", () => {
    const poller = readFileSync("desktop/src/main/poller.ts", "utf8");
    const closeTab = poller.slice(
      poller.indexOf("case 'close_tab':"),
      poller.indexOf("case 'open_shell':"),
    );
    assert.match(closeTab, /isPtyBacked\(tab\) && auto[\s\S]*autoClosePty\(tab\)/);
    assert.match(closeTab, /warning = 'kept-open'/);
    const runtime = readFileSync("desktop/src/main/pty-runtime.ts", "utf8");
    const fn = (name: string) => {
      const from = runtime.indexOf(`export async function ${name}(`);
      assert.ok(from > 0, name);
      return runtime.slice(from, runtime.indexOf("\nexport ", from + 10));
    };
    // Hours idle: asked, never ended directly. The close writes an idle end
    // record, so Earlier can say when and why.
    assert.match(fn("closeIdleSessions"), /autoClosePty\(tab, "idle"\)/);
    assert.doesNotMatch(fn("closeIdleSessions"), /terminatePty\(/);
    assert.match(fn("autoClosePty"), /terminatePty\(tab, why\)/);
    assert.match(fn("terminatePty"), /noteSessionEnd\(tab, why/);
    assert.match(runtime, /recordSessionEnd\(\{/);
    // Builder full: a kept session is `busy`, and sessionToPark never takes one.
    assert.match(fn("ensureAgentSlot"), /busy: Boolean\(ptyKeepReason\(open\)\)/);
    // The session is told its tab, so the lock's records name it exactly.
    assert.match(runtime, /env: \{\s+\.\.\.runEnv,\s+LOKI_TAB: tab,/);
    // The server's two own closes (run closed; idle one-off) share one payload.
    const oneOff = readFileSync("src/lib/orchestration/one-off-close.ts", "utf8");
    assert.equal(oneOff.match(/"close_tab"/g)?.length, 1);
    assert.match(oneOff, /"close_tab", oneOffClosePayload\(/);
  });

  await check("a full builder never parks a session that is kept", () => {
    const now = Date.now();
    const idle = now - PARK_MIN_IDLE_MS - 60_000;
    assert.equal(
      sessionToPark({
        now,
        sessions: [
          { tab: "loki~f12a2a6c", lastActivityAt: idle - 1000, busy: true },
          { tab: "kivvi", lastActivityAt: idle },
        ],
      }),
      "kivvi",
    );
    assert.equal(
      sessionToPark({
        now,
        sessions: [{ tab: "loki~f12a2a6c", lastActivityAt: idle, busy: true }],
      }),
      null,
    );
  });

  await check("a run at the lock is working, so the reaper does not call it quiet", () => {
    assert.equal(isWorkingBeat({ outputBytes: 0, blocked: null }), false);
    assert.equal(isWorkingBeat({ outputBytes: 0, blocked: null, busy: RUN_BUSY.LOCK_WAIT }), true);
    assert.equal(isWorkingBeat({ outputBytes: 40, blocked: null, busy: RUN_BUSY.LOCK_HELD }), true);
    assert.equal(isRunBusy("lock-wait"), true);
    assert.equal(isRunBusy("uncommitted"), false, "holding work is not working");
    assert.equal(isRunBusy(undefined), false);
    // Silence at the lock still beats, once per window.
    const t = Date.now();
    const quiet = {
      bytesSinceBeat: 0,
      startedAt: t - 600_000,
      lastBeatAt: t - RUN_PROGRESS_BEAT_MS - 1,
    };
    assert.equal(shouldBeat(quiet, t), "wait");
    assert.equal(shouldBeat({ ...quiet, busy: RUN_BUSY.LOCK_WAIT }, t), "beat");
    assert.equal(
      shouldBeat({ ...quiet, busy: RUN_BUSY.LOCK_WAIT, lastBeatAt: t - 1000 }, t),
      "wait",
    );
    const route = readFileSync("src/app/api/control/runs/[id]/progress/route.ts", "utf8");
    assert.match(route, /isWorkingBeat\(\{ outputBytes, blocked, busy, quietMs \}\)/);
    const runner = readFileSync("desktop/src/main/run-progress.ts", "utf8");
    assert.match(runner, /ptyKeepReason\(t\.tab, \{ withWork: false \}\)/);
  });

  await check("the session list shows a waiting session as working, and why one was kept", () => {
    const now = Date.parse("2026-12-05T19:20:00Z");
    const facts = sanitizePaneSessionFacts({
      heavyLockWaitSince: "2026-12-05T19:06:00Z",
      keptOpen: "lock-wait",
    });
    assert.deepEqual(facts, {
      heavyLockWaitSince: "2026-12-05T19:06:00.000Z",
      keptOpen: "lock-wait",
    });
    assert.deepEqual(
      sanitizePaneSessionFacts({ keptOpen: "because", heavyLockWaitSince: "soon" }),
      {},
    );
    const pane = (tab: string, more: object) => ({
      tab,
      paneIndex: 0,
      cwd: `/w/${tab}`,
      agentCli: "claude",
      ...more,
    });
    const rows = buildSessionIndex({
      now,
      runs: [],
      snapshots: [
        {
          channel: "cloud",
          observedAt: new Date(now - 5_000),
          openTabs: ["loki~f12a2a6c", "kivvi"],
          panes: [pane("loki~f12a2a6c", facts), pane("kivvi", {})] as never,
        },
      ],
    });
    const waitingRow = rows.find((r) => r.tab === "loki~f12a2a6c")!;
    assert.equal(waitingRow.state, "working");
    assert.equal(waitingRow.heavyLockWaitSince, "2026-12-05T19:06:00.000Z");
    assert.equal(waitingRow.keptOpen, "lock-wait");
    assert.equal(rows.find((r) => r.tab === "kivvi")!.state, "idle");
    // And it is never the one Loki would park.
    assert.equal(longestIdleSession(rows, "cloud")?.tab, "kivvi");
  });

  await check("the rule: a session running a command it started is kept", () => {
    assert.equal(sessionKeepReason({ commandRunning: true }), "command-running");
    // The lock is the more exact reason; work held is the one that stays.
    assert.equal(sessionKeepReason({ commandRunning: true, holdsLock: true }), "lock-held");
    assert.equal(sessionKeepReason({ commandRunning: true, uncommitted: 3 }), "command-running");
    assert.equal(isRunBusy("command-running"), true);
    assert.equal(
      isWorkingBeat({ outputBytes: 0, blocked: null, busy: RUN_BUSY.COMMAND }),
      true,
      "a run whose session waits on its own verify is not quiet",
    );
    const t = Date.parse("2026-12-05T21:15:00Z");
    assert.equal(
      shouldBeat(
        {
          bytesSinceBeat: 0,
          lastBeatAt: t - RUN_PROGRESS_BEAT_MS - 1,
          startedAt: t - 3_600_000,
          busy: RUN_BUSY.COMMAND,
        },
        t,
      ),
      "beat",
      "silence with a reason is still reported",
    );
  });

  await check("the watcher's record: fresh counts, stale or malformed is unknown", () => {
    const now = Date.parse("2026-12-05T21:15:00Z");
    const since = Math.round((now - 40 * 60_000) / 1000);
    const text = `commands=2 since=${since} at=${Math.round(now / 1000)}\n`;
    assert.deepEqual(parseSessionCommands(text, now - 20_000, now), {
      commands: 2,
      since: since * 1000,
    });
    assert.equal(sessionCommandRunning(parseSessionCommands(text, now - 20_000, now), now), true);
    // The watcher stopped touching it: the session is gone, nothing is known.
    assert.equal(parseSessionCommands(text, now - SESSION_WATCH_FRESH_MS - 1, now), null);
    assert.equal(parseSessionCommands("garbage", now, now), null);
    assert.deepEqual(parseSessionCommands("commands=0 since=0 at=1", now, now), {
      commands: 0,
      since: null,
    });
    assert.equal(sessionCommandRunning({ commands: 0, since: null }, now), false);
    assert.equal(sessionCommandRunning(null, now), false, "unknown is not running");
    // A dev server left on for hours is not work in progress.
    assert.equal(
      sessionCommandRunning({ commands: 1, since: now - SESSION_COMMAND_MAX_MS - 1 }, now),
      false,
    );
    assert.doesNotMatch(SESSION_WATCH_SCRIPT, /'/, "the launch line passes it in single quotes");
  });

  await check("the builder reads the record; a session with a command running is kept", () => {
    const wHome = join(dir, "watch-home");
    const tab = "loki~f12a2a6c";
    const file = sessionWatchFile(tab, wHome);
    assert.equal(file, join(wHome, ".loki", "session-live", "loki-f12a2a6c"));
    assert.equal(readSessionCommands(tab, wHome), null, "no record: unknown");
    const facts = { tab, dir: null, lock: null, waiters: [], withWork: false, home: wHome };
    assert.equal(sessionKeep(facts), null);
    mkdirSync(join(wHome, ".loki", "session-live"), { recursive: true });
    const nowS = Math.round(Date.now() / 1000);
    writeFileSync(file, `commands=1 since=${nowS - 600} at=${nowS}\n`);
    assert.equal(sessionKeep(facts), "command-running");
    writeFileSync(file, `commands=0 since=0 at=${nowS}\n`);
    assert.equal(sessionKeep(facts), null);
    // Left by a session that was killed: old, so it says nothing.
    writeFileSync(file, `commands=1 since=${nowS - 600} at=${nowS}\n`);
    const old = new Date(Date.now() - SESSION_WATCH_FRESH_MS - 5_000);
    utimesSync(file, old, old);
    assert.equal(sessionKeep(facts), null);
  });

  await check("every session the builder starts has the watcher on its launch line", () => {
    const launch = readFileSync("src/lib/agent-execution/launch.ts", "utf8");
    assert.match(
      launch,
      /sessionWatchPrefix\(args\.watchRecord, undefined, args\.dir\) \+ launchCommand/,
    );
    const runtime = readFileSync("desktop/src/main/pty-runtime.ts", "utf8");
    assert.match(runtime, /watchRecord: sessionWatchFile\(tab\)/);
    // The run's beat asks the same rule, so a run whose session runs a
    // command is not closed as gone quiet.
    const beat = readFileSync("desktop/src/main/run-progress.ts", "utf8");
    assert.match(beat, /ptyKeepReason\(t\.tab, \{ withWork: false \}\)/);
    assert.match(beat, /isRunBusy\(keep\) \? keep : null/);
    const prefix = sessionWatchPrefix("/home/u/.loki/session-live/loki-x", undefined, "/w/lane");
    assert.match(prefix, /^\{ bash -c '/);
    assert.ok(
      prefix.endsWith(
        `' _ "$$" '/home/u/.loki/session-live/loki-x' 20 '/w/lane' "$!" </dev/null >/dev/null 2>&1 & disown; } 2>/dev/null; `,
      ),
    );
  });

  if (existsSync("/proc/self/stat")) {
    await check("the watcher sees a background command, and ends with the session", async () => {
      const wDir = join(dir, "watch-run");
      mkdirSync(wDir, { recursive: true });
      const record = join(wDir, "live", "record");
      // The agent: quiet, then a command of its own in a shell, then quiet.
      const agent = join(wDir, "agent");
      // The command is two processes below the agent, as a background
      // session's is (agent, its daemon, the session, the shell).
      writeFileSync(
        agent,
        "#!/bin/bash\nsleep 2\nenv sh -c \"env bash -c 'sleep 3; true'; true\"\nsleep 3\n",
        { mode: 0o755 },
      );
      const prefix = sessionWatchPrefix(record, 1, join(wDir, "lane"));
      const child = spawn("bash", ["-c", `${prefix}cd '${wDir}' && ./agent; echo ended`], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      child.stdout.on("data", (b) => (out += String(b)));
      child.stderr.on("data", (b) => (out += String(b)));
      const exited = new Promise<void>((r) => child.on("exit", () => r()));
      const seen = new Set<number>();
      const readNow = () => {
        try {
          return parseSessionCommands(readFileSync(record, "utf8"), Date.now());
        } catch {
          return null;
        }
      };
      const until = Date.now() + 20_000;
      let done = false;
      void exited.then(() => (done = true));
      while (!done && Date.now() < until) {
        const r = readNow();
        if (r) seen.add(r.commands);
        await sleep(200);
      }
      assert.ok(done, "the session ended");
      assert.equal(out.trim(), "ended", "the watcher prints nothing into the session");
      assert.ok(
        [...seen].some((c) => c >= 1),
        `the command was seen running (saw ${[...seen].join(",")})`,
      );
      assert.ok(seen.has(0), "and the quiet before or after it was seen as quiet");
      // The watcher ends with the session and takes its record with it.
      const gone = Date.now() + 5_000;
      while (existsSync(record) && Date.now() < gone) await sleep(200);
      assert.equal(existsSync(record), false, "no record is left behind");
    });
  }

  if (existsSync("/proc/self/stat")) {
    await check("a command in the session's own folder counts, whoever started it", async () => {
      // Off a sealed machine a background session runs under Claude Code's
      // daemon, which the launch shell did not start: its shells are told by
      // where they work.
      const wDir = join(dir, "watch-cwd");
      const lane = join(wDir, "lane");
      mkdirSync(lane, { recursive: true });
      const record = join(wDir, "live", "record");
      const prefix = sessionWatchPrefix(record, 1, lane);
      const session = spawn("bash", ["-c", `${prefix}sleep 6; echo ended`], { stdio: "ignore" });
      const elsewhere = spawn("bash", ["-c", "sleep 4; true"], {
        cwd: lane,
        detached: true,
        stdio: "ignore",
      });
      let saw = 0;
      const until = Date.now() + 5_000;
      while (Date.now() < until && saw === 0) {
        try {
          saw = parseSessionCommands(readFileSync(record, "utf8"), Date.now())?.commands ?? 0;
        } catch {
          // not written yet
        }
        await sleep(200);
      }
      elsewhere.kill();
      await new Promise<void>((r) => session.on("exit", () => r()));
      assert.ok(saw >= 1, "the shell working in the session's folder was counted");
    });
  }

  if (existsSync("/proc/self/stat")) {
    await check("Loki's own memory guard is not a command the agent runs", async () => {
      // The guard is a shell that lives as long as the session. Counted, it
      // made every idle sealed session read as at work for six hours.
      const wDir = join(dir, "watch-guard");
      mkdirSync(join(wDir, "lane"), { recursive: true });
      const record = join(wDir, "live", "record");
      const guard = commandGuardPrefix(commandGuardFiles(wDir, "shop"), 1);
      const watch = sessionWatchPrefix(record, 1, join(wDir, "lane"));
      // The agent sits at its prompt until told, then runs one command.
      const go = join(wDir, "go");
      const stop = join(wDir, "stop");
      const waitFor = (file: string) =>
        `for i in $(seq 200); do [ -e "${file}" ] && break; sleep 0.2; done`;
      const line = `${guard}${watch}${waitFor(go)}; bash -c '${waitFor(stop)}; true'; true`;
      const session = spawn("bash", ["-c", line], { cwd: join(wDir, "lane"), stdio: "ignore" });
      const exited = new Promise<void>((r) => session.on("exit", () => r()));
      const counts = async (enough: (seen: number[]) => boolean) => {
        const seen: number[] = [];
        for (let i = 0; i < 100 && !enough(seen); i++) {
          try {
            const now = parseSessionCommands(readFileSync(record, "utf8"), Date.now());
            if (now) seen.push(now.commands);
          } catch {
            // not written yet
          }
          await sleep(300);
        }
        return seen;
      };
      const idle = await counts((seen) => seen.length >= 8);
      writeFileSync(go, "");
      const busy = await counts((seen) => seen.some((c) => c >= 1));
      writeFileSync(stop, "");
      await exited;
      assert.ok(idle.length > 0, "the watcher wrote while the agent was idle");
      assert.equal(Math.max(...idle), 0, "an idle session runs no command");
      assert.ok(Math.max(...busy) >= 1, "and its real command is still seen");
    });
  }

  await check("a command silent for an hour no longer counts as a run's work", () => {
    const beat = { outputBytes: 0, blocked: null, busy: RUN_BUSY.COMMAND };
    assert.equal(isWorkingBeat({ ...beat, quietMs: 20 * 60_000 }), true);
    assert.equal(isWorkingBeat({ ...beat, quietMs: null }), true, "unknown is not silence");
    assert.equal(isWorkingBeat({ ...beat, quietMs: 60 * 60_000 }), false);
    const lock = { ...beat, busy: RUN_BUSY.LOCK_WAIT, quietMs: 3 * 60 * 60_000 };
    assert.equal(isWorkingBeat(lock), true, "its turn at the heavy step is still to come");
  });

  await check("a commit never waits for the heavy-step lock", () => {
    const preCommit = readFileSync(".husky/pre-commit", "utf8");
    assert.doesNotMatch(preCommit, /heavy-step|heavy_step|HEAVY/);
    const rules = readFileSync(".loki/lane-rules.md", "utf8");
    assert.match(rules, /commit[^.]*never[^.]*lock/i);
  });

  rmSync(dir, { recursive: true, force: true });
  console.log(`\nsession-keep: ${n} checks passed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
