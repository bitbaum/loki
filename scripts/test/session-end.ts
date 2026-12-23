/**
 * A session never vanishes silently (R87) and a runner restart does not drop
 * a restored session (R97). Pure rules: reasons, listing, resume copy, and
 * the model/effort that must survive a reconnect.
 *
 * Run: npx tsx scripts/test/session-end.ts
 */
import "./lib/state-dir";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  WATCHDOG_STOP_SETTLES_MS,
  resumeAfterEndPrompt,
  sanitizeSessionEnds,
  sessionEndAction,
  sessionEndReason,
  sessionEndUnexpected,
  settleSessionEnd,
  endsToAnnounce,
  unexpectedEnds,
  type SessionEnd,
} from "../../src/lib/session-end";
import { buildSessionIndex } from "../../src/lib/session-index";
import { runsEndedByRestart } from "../../src/lib/orchestration/runner-restart";
import { boxMemoryCapBytes } from "../../src/lib/agent-execution/box-watch";
import { codexAdapter } from "../../src/lib/agents/codex";
import {
  endedSessions,
  forgetWatchdogStop,
  recordSessionEnd,
  resetSessionEndsForTest,
} from "../../desktop/src/main/session-ends";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const NOW = Date.parse("2026-12-21T14:52:00Z");
const AT = "2026-12-21T14:35:00.000Z";
const HELD = 10.8 * 1024 ** 3;
const CAP = 7 * 1024 ** 3;

const end = (over: Partial<SessionEnd> & Pick<SessionEnd, "why">): SessionEnd => ({
  tab: "loki",
  at: AT,
  unexpected: true,
  folder: "/home/ubuntu/.loki/worktrees/loki",
  task: "PR 1884",
  model: "gpt-5.2",
  effort: "high",
  ...over,
});

check("memory stop names the real hold and the real cap, with the time", () => {
  const text = sessionEndReason(
    {
      why: "over-memory",
      at: AT,
      heldBytes: HELD,
      capBytes: CAP,
    },
    NOW,
  );
  assert.equal(text, "Stopped by Loki: memory 10.8 GB of 7.0 GB, today 15:35.");
  assert.doesNotMatch(text, /4\.5/);
});

check("the cap in the sentence is the configured adaptive cap, not a hardcoded size", () => {
  const cap = boxMemoryCapBytes(
    { LOKI_BOX_MEMORY_MAX: "7g" },
    { memAvailableBytes: 8 * 1024 ** 3, memTotalBytes: 16 * 1024 ** 3 },
  );
  assert.ok(cap >= 7 * 1024 ** 3);
  const text = sessionEndReason(
    {
      why: "over-memory",
      at: AT,
      heldBytes: HELD,
      capBytes: cap,
    },
    NOW,
  );
  assert.match(text, new RegExp(`${(cap / 1024 ** 3).toFixed(1)} GB`));
});

for (const why of ["reaper", "crash", "quota", "idle", "exit", "runner-restart"] as const) {
  check(`${why} has a plain-words reason`, () => {
    const text = sessionEndReason({ why, at: AT }, NOW);
    assert.ok(text.length > 10);
    assert.doesNotMatch(text, /cgroup|gVisor|podman|lane|SIGTERM/i);
  });
}

check("a working session that crashes is unexpected; an idle close is not", () => {
  assert.equal(sessionEndUnexpected("crash", true), true);
  assert.equal(sessionEndUnexpected("over-memory", true), true);
  assert.equal(sessionEndUnexpected("idle", false), false);
  assert.equal(sessionEndUnexpected("closed", true), false);
});

check("every ended session offers Resume", () => {
  assert.equal(sessionEndAction("over-memory"), "Resume");
  assert.equal(sessionEndAction("crash"), "Resume");
  assert.equal(sessionEndAction("quota"), "Resume");
});

check("resume keeps the same task and the same worktree", () => {
  const prompt = resumeAfterEndPrompt(end({ why: "over-memory" }));
  assert.match(prompt, /worktree is still at/);
  assert.match(prompt, /PR 1884/);
  assert.match(prompt, /Continue the same work/);
});

check("an ended project tab stays in the index under Earlier, with the reason", () => {
  const rows = buildSessionIndex({
    now: NOW,
    snapshots: [
      {
        channel: "cloud",
        observedAt: new Date(NOW - 5_000),
        openTabs: [],
        panes: [],
        ended: [end({ why: "over-memory", heldBytes: HELD, capBytes: CAP })],
      },
    ],
    runs: [],
  });
  const row = rows.find((r) => r.tab === "loki");
  assert.ok(row, "the ended session is listed");
  assert.equal(row!.liveness, "ended_resumable");
  assert.equal(row!.ended?.why, "over-memory");
  assert.equal(row!.model, "gpt-5.2");
  assert.equal(row!.effort, "high");
  assert.match(sessionEndReason(row!.ended!), /10\.8 GB/);
});

for (const why of ["over-memory", "reaper", "crash", "quota"] as const) {
  check(`stop by ${why}: listed, resumable, same folder`, () => {
    const rows = buildSessionIndex({
      now: NOW,
      snapshots: [
        {
          channel: "cloud",
          observedAt: new Date(NOW - 5_000),
          openTabs: [],
          panes: [],
          ended: [end({ why })],
        },
      ],
      runs: [],
    });
    const row = rows.find((r) => r.tab === "loki")!;
    assert.equal(row.liveness, "ended_resumable");
    assert.equal(row.folder, "/home/ubuntu/.loki/worktrees/loki");
    assert.equal(row.ended?.why, why);
  });
}

check("unexpected ends that are not live are the ones that alert", () => {
  const due = unexpectedEnds(
    [end({ why: "crash" }), end({ tab: "other", why: "idle", unexpected: false })],
    [],
    NOW,
  );
  assert.equal(due.length, 1);
  assert.equal(due[0]!.why, "crash");
  assert.equal(unexpectedEnds([end({ why: "crash" })], ["loki"], NOW).length, 0);
});

check("every end that is not live again is announced, including a close", () => {
  const due = endsToAnnounce(
    [
      end({ why: "closed", unexpected: false }),
      end({ tab: "other", why: "exit", unexpected: false }),
    ],
    [],
    NOW,
  );
  assert.equal(due.length, 2);
  assert.equal(
    endsToAnnounce([end({ why: "closed", unexpected: false })], ["loki"], NOW).length,
    0,
  );
});

check("sanitize keeps a well-formed end and drops junk", () => {
  const kept = sanitizeSessionEnds([
    end({ why: "quota" }),
    { tab: "x", why: "because", at: AT },
    "nope",
  ]);
  assert.equal(kept.length, 1);
  assert.equal(kept[0]!.why, "quota");
});

// ── 22 Dec 2026: the stop's reason was overwritten ───────────────────────

const later = (ms: number) => new Date(Date.parse(AT) + ms).toISOString();

check("the close and the exit that follow a stop keep the stop's reason", () => {
  const stop = end({ why: "over-memory", heldBytes: HELD, capBytes: CAP });
  // loki~99c50a99: stopped 14:44:40, written again as "closed" at 14:44:45.
  // loki~a3fa10a0: its process exited first and was written as "crash".
  for (const why of ["closed", "crash", "exit", "quota"] as const) {
    const kept = settleSessionEnd(
      stop,
      end({ why, at: later(5_400), unexpected: false, filesKept: true, snapshotDir: "/kept" }),
    );
    assert.equal(kept.why, "over-memory");
    assert.equal(kept.at, AT);
    assert.equal(kept.heldBytes, HELD);
    assert.equal(kept.unexpected, true);
    assert.equal(
      sessionEndReason(kept, NOW),
      "Stopped by Loki: memory 10.8 GB of 7.0 GB, today 15:35. Uncommitted files were copied to /kept.",
    );
  }
});

check("a later end that is not part of the stop is its own", () => {
  const stop = end({ why: "over-memory", heldBytes: HELD, capBytes: CAP });
  const closed = end({ why: "closed", at: later(WATCHDOG_STOP_SETTLES_MS + 1) });
  assert.equal(settleSessionEnd(stop, closed).why, "closed");
  assert.equal(settleSessionEnd(null, closed).why, "closed");
  assert.equal(settleSessionEnd(stop, { ...closed, at: later(10), tab: "heidi" }).why, "closed");
  // Only the watchdog's stops win: a restart after a crash is what it says.
  assert.equal(settleSessionEnd(end({ why: "crash" }), { ...closed, at: later(10) }).why, "closed");
});

check("the runner writes a stop once: closed after it does not replace it", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "loki-session-ends-"));
  const before = process.env.LOKI_STATE_DIR;
  process.env.LOKI_STATE_DIR = home;
  try {
    resetSessionEndsForTest();
    const t = Date.parse(AT);
    recordSessionEnd({ tab: "loki~a", why: "over-memory", now: t, heldBytes: HELD, capBytes: CAP });
    recordSessionEnd({ tab: "Loki~A", why: "closed", now: t + 5_400, filesKept: true });
    const rows = endedSessions(t + 6_000);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.why, "over-memory");
    assert.equal(rows[0]!.capBytes, CAP);
    assert.equal(rows[0]!.filesKept, true);
    const saved = JSON.parse(fs.readFileSync(path.join(home, "session-ends.json"), "utf8")) as {
      why: string;
    }[];
    assert.deepEqual(
      saved.map((r) => r.why),
      ["over-memory"],
    );
    // Resumed, then closed by the person a moment later: that is a close.
    forgetWatchdogStop("loki~a");
    recordSessionEnd({ tab: "loki~a", why: "closed", now: t + 30_000 });
    assert.equal(endedSessions(t + 31_000)[0]!.why, "closed");
  } finally {
    process.env.LOKI_STATE_DIR = before;
    resetSessionEndsForTest();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

check("the runner writes the reason down before it kills anything", () => {
  const watch = fs.readFileSync("desktop/src/main/box-watch.ts", "utf8");
  const stopBox = watch.slice(watch.indexOf("async function stopBox("));
  const at = (what: string) => {
    const i = stopBox.indexOf(what);
    assert.ok(i > 0, what);
    return i;
  };
  assert.ok(at("noteSessionEnd(sessionTab, stop.why") < at("process.kill("));
  assert.ok(at("recordStop(sessionTab, stop") < at("process.kill("));
  assert.ok(at("terminatePty(sessionTab, stop.why, copied)") > at('"SIGKILL"'));
});

check("a runner restart does not close a run whose session was reopened", () => {
  const BOOT = Date.parse("2026-12-21T15:22:00Z");
  const facts = [
    {
      id: "live",
      channel: "cloud",
      firstSessionEventAtMs: BOOT - 60_000,
      lastSessionEventAtMs: BOOT - 1_000,
      hasOutstandingCommand: false,
      sessionTab: "loki",
    },
    {
      id: "gone",
      channel: "cloud",
      firstSessionEventAtMs: BOOT - 60_000,
      lastSessionEventAtMs: BOOT - 1_000,
      hasOutstandingCommand: false,
      sessionTab: "heidi",
    },
  ];
  const closed = runsEndedByRestart(facts, {
    bootedAtMs: BOOT,
    channel: "cloud",
    openTabs: ["loki"],
  });
  assert.deepEqual(closed, ["gone"]);
});

check("Codex launch keeps the chosen model and effort", () => {
  process.env.CODEX_HOME = "/tmp/loki-codex-session-end";
  const cmd = codexAdapter.buildLaunchCommand({
    dir: "/tmp/project",
    model: undefined,
    effort: "high",
    resumeLatest: true,
  });
  assert.match(cmd, /model_reasoning_effort/);
  assert.match(cmd, /high/);
  assert.match(cmd, /resume --last/);
});

console.log(`session-end: ${n} checks ok`);
