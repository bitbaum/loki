/**
 * A session never vanishes silently (R87) and a runner restart does not drop
 * a restored session (R97). Pure rules: reasons, listing, resume copy, and
 * the model/effort that must survive a reconnect.
 *
 * Run: npx tsx scripts/test/session-end.ts
 */
import assert from "node:assert/strict";
import {
  resumeAfterEndPrompt,
  sanitizeSessionEnds,
  sessionEndAction,
  sessionEndReason,
  sessionEndUnexpected,
  endsToAnnounce,
  unexpectedEnds,
  type SessionEnd,
} from "../../src/lib/session-end";
import { buildSessionIndex } from "../../src/lib/session-index";
import { runsEndedByRestart } from "../../src/lib/orchestration/runner-restart";
import { boxMemoryCapBytes } from "../../src/lib/agent-execution/box-watch";
import { codexAdapter } from "../../src/lib/agents/codex";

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
  assert.match(text, /Stopped by Loki today 15:35/);
  assert.match(text, /10\.8 GB/);
  assert.match(text, /7\.0 GB/);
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

check("Resume or Relaunch is offered from the reason", () => {
  assert.equal(sessionEndAction("over-memory"), "Resume");
  assert.equal(sessionEndAction("crash"), "Relaunch");
  assert.equal(sessionEndAction("quota"), "Relaunch");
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
