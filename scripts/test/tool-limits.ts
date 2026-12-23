/**
 * A tool's own limits, read and used (R71, R85, R86). The Codex line below is
 * the shape Codex writes; the numbers are from 21-22 Dec 2026.
 *
 * Run: npx tsx scripts/test/tool-limits.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { claudeLimitSettings, readClaudeLimits } from "@/lib/agents/claude-limits";
import { readCodexLimits } from "@/lib/agents/codex-limits";
import {
  codexLimitsFromLog,
  limitLines,
  sanitizeToolLimits,
  tightestWindow,
  toolQuotaOf,
} from "@/lib/agents/tool-limits";
import { toolBudgetAdvice } from "@/lib/budget-advice";

const NOW = Date.parse("2026-12-21T15:22:00Z");
const RESET = Date.parse("2026-12-26T22:20:00Z");
const line = (weekUsed: number, at = "2026-12-21T15:00:00.000Z", id = "codex") =>
  JSON.stringify({
    timestamp: at,
    type: "event_msg",
    payload: {
      type: "token_count",
      rate_limits: {
        limit_id: id,
        primary: { used_percent: 0, window_minutes: 300, resets_at: (NOW + 3_600_000) / 1000 },
        secondary: { used_percent: weekUsed, window_minutes: 10080, resets_at: RESET / 1000 },
      },
    },
  });

// The newest whole line of the plan's own limit wins; another meter and a cut line do not.
const log = ['l":{"rate_limits"', line(40), line(78), line(1, undefined, "premium")].join("\n");
const limits = codexLimitsFromLog(log)!;
assert.equal(tightestWindow(limits, NOW)?.used, 0.78);
assert.equal(codexLimitsFromLog("no limits here"), null);

const codex = { id: "codex", models: ["gpt-6.2-sol", "gpt-6.1-terra"], limits };
const quota = toolQuotaOf(codex, NOW);
assert.equal(Math.round(quota.remaining! * 100), 22);
assert.equal(quota.resetsAt, RESET);
assert.equal(quota.out, false);

// 22% left with five days to go: said with the share, the reset and a cheaper model.
const warn = toolBudgetAdvice(codex, "Codex", "gpt-6.2-sol", NOW);
assert.equal(warn.kind, "warn");
assert.match(warn.line, /22%/);
assert.match(warn.line, /26 Dec/);
assert.match(warn.line, /23:20/);
assert.equal(warn.suggestModel, "gpt-6.1-terra");
// The cheapest model has nothing below it, and no other vendor is named.
assert.equal(toolBudgetAdvice(codex, "Codex", "gpt-6.1-terra", NOW).suggestModel, null);

// 60% used on the last day lasts: nothing is said.
const lastDay = { ...codex, limits: codexLimitsFromLog(line(60))! };
assert.equal(toolBudgetAdvice(lastDay, "Codex", null, RESET - 86_400_000).kind, "none");
// Little used: nothing is said however early it is.
const early = { ...codex, limits: codexLimitsFromLog(line(20))! };
assert.equal(toolBudgetAdvice(early, "Codex", null, NOW).kind, "none");

// All windows have started again: unknown, never plenty.
assert.equal(toolQuotaOf(codex, RESET + 1).remaining, null);
assert.equal(toolQuotaOf({ id: "claude" }, NOW).remaining, null);

assert.deepEqual(sanitizeToolLimits(JSON.parse(JSON.stringify(limits))), limits);
assert.equal(sanitizeToolLimits({ windows: [{ used: 7 }], readAt: "x" }), null);

const home = fs.mkdtempSync(path.join(os.tmpdir(), "tool-limits-"));
try {
  assert.equal(readCodexLimits(home), null);
  const day = path.join(home, ".codex/sessions/2026/12/21");
  fs.mkdirSync(day, { recursive: true });
  fs.writeFileSync(path.join(day, "rollout-a.jsonl"), line(50, "2026-12-21T10:00:00.000Z"));
  fs.writeFileSync(path.join(day, "rollout-b.jsonl"), line(78));
  assert.equal(tightestWindow(readCodexLimits(home), NOW)?.used, 0.78);

  // Claude Code: its status line keeps the message that carries limits (R71).
  assert.equal(readClaudeLimits(home), null);
  const own = path.join(home, "own.json");
  fs.writeFileSync(own, JSON.stringify({ statusLine: { type: "command", command: "mine" } }));
  assert.equal(claudeLimitSettings([own]), null, "a person's own status line stays");
  const settings = JSON.parse(claudeLimitSettings([path.join(home, "none.json")])!);
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  const say = (message: unknown) =>
    execFileSync("sh", ["-c", settings.statusLine.command], {
      env: { PATH: process.env.PATH, HOME: home } as unknown as NodeJS.ProcessEnv,
      input: JSON.stringify(message),
      encoding: "utf8",
    });
  const resets = Math.floor(NOW / 1000) + 3600;
  const five = { used_percentage: 23.5, resets_at: resets };
  const seven = { used_percentage: 41.5, resets_at: resets + 86_400 };
  assert.equal(say({ rate_limits: { five_hour: five, seven_day: seven } }), "", "prints nothing");
  say({ model: { id: "x" } });
  const claude = readClaudeLimits(home)!;
  assert.deepEqual(
    claude.windows.map((w) => [w.minutes, w.used]),
    [
      [300, 0.235],
      [10080, 0.415],
    ],
  );
  assert.deepEqual(fs.readdirSync(path.join(home, ".claude")), ["loki-limits.json"]);

  // What Compute lists: every window, the plan, when it was read; never made up.
  const lines = (over: object) =>
    limitLines({ id: "codex", label: "Codex", limits: { ...claude, ...over } }, NOW);
  const shown = lines({ readAt: new Date(NOW).toISOString() });
  assert.match(shown[0]!, /^5-hour limit: 24% used, starts again \w{3} \d+ \w{3} \d\d:\d\d$/);
  assert.match(shown[1]!, /^Weekly limit: 42% used/);
  assert.match(shown[2]!, /from Claude Code's status line$/);
  const old = lines({
    plan: "plus",
    credits: "0",
    readAt: new Date(NOW - 3_600_000).toISOString(),
  });
  assert.ok(old.includes("Plan: Plus · credits left: 0"));
  assert.match(old.at(-1)!, /It may have changed since\.$/);
  assert.match(limitLines({ id: "cursor", label: "Cursor" }, NOW)[0]!, /^Limits unknown/);
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}

console.log("tool-limits: ok");
