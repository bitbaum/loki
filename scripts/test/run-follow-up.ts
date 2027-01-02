/**
 * A failed automated run is followed up (R118): started again, asked about, or
 * it says what it needs.
 *
 * Run: npx tsx scripts/test/run-follow-up.ts
 */
import assert from "node:assert/strict";
import {
  parseRunRetryPayload,
  planFollowUp,
  runsMissed,
  runsToFollowUp,
  type FailedRun,
} from "@/lib/runs/follow-up";
import type { LaunchToolView } from "@/lib/agents/launch-tool-state";
import { EMPTY_SWITCH_POLICY, type SwitchPolicy } from "@/lib/switch-policy";
import { failedRunItems } from "@/lib/inbox/list";

const now = Date.parse("2026-12-22T08:17:00Z");
const min = 60_000;
const run = (id: string, over: Partial<FailedRun> = {}): FailedRun => ({
  id,
  projectKey: id,
  adapter: "claude",
  outcome: "error",
  error: "claude cannot generate because its usage limit is exhausted",
  startedAt: new Date(now - 40 * min),
  finishedAt: new Date(now - 10 * min),
  priorRunId: null,
  followUp: null,
  sentByPerson: false,
  ...over,
});

const failed = [
  run("a"),
  run("mine", { sentByPerson: true }),
  run("done", { followUp: { at: "", kind: "asked", line: "" } }),
  run("old", { finishedAt: new Date(now - 5 * 60 * min) }),
  run("ok", { outcome: "success" }),
  run("b"),
  run("b-again", { projectKey: "b", outcome: null, startedAt: new Date(now - 5 * min) }),
];
assert.deepEqual(
  runsToFollowUp(failed, now).map((r) => r.id),
  ["a"],
);
assert.deepEqual(
  runsMissed(failed, now).map((r) => r.id),
  ["old"],
  "too late to start again, but never left without a word",
);

const tool = (id: string, startable = true) =>
  ({ id, label: id, startable, lastResort: id === "grok" }) as LaunchToolView;
const plan = (
  over: Partial<FailedRun>,
  tools: LaunchToolView[],
  policy: Partial<SwitchPolicy> = {},
) =>
  planFollowUp({
    run: run("x", over),
    machines: [{ id: "cloud", name: "Loki Cloud", online: true, tools }],
    order: ["claude", "codex"],
    policy: { ...EMPTY_SWITCH_POLICY, ...policy },
    toolName: (id) => id,
  });
const both = [tool("claude", false), tool("codex"), tool("grok")];
const auto = { tools: { codex: "automatic", claude: "automatic" } } as const;

const over = plan({}, both, auto);
assert.ok(over.kind === "start" && over.tool === "codex", "out of usage: the next tool");
assert.equal(plan({}, both).kind, "start", "by default the next of the three goes on");
const asks = { tools: { codex: "ask" } } as const;
assert.equal(plan({}, both, asks).kind, "ask", "not against the person's own choice");
const late = plan({ outcome: "timeout", error: "timed out" }, [tool("claude")], auto);
assert.ok(late.kind === "start" && late.tool === "claude", "a timeout goes again on the same tool");
const grok = plan({}, [tool("claude", false), tool("grok")], { tools: { grok: "automatic" } });
assert.ok(grok.kind === "ask" && grok.tool === "grok", "Grok is never automatic");
const twice = plan({ priorRunId: "y" }, both, auto);
assert.ok(twice.kind === "stop" && /twice/.test(twice.line));
const auth = plan({ error: "claude is not authenticated" }, both, auto);
assert.ok(auth.kind === "stop" && /Sign it in/.test(auth.line));
const none = plan({}, [tool("claude", false)], auto);
assert.ok(none.kind === "stop" && /ran out of its limit/.test(none.line));

assert.deepEqual(parseRunRetryPayload({ kind: "run_retry", runId: "1", tool: "codex", x: 1 }), {
  kind: "run_retry",
  runId: "1",
  tool: "codex",
});
assert.equal(parseRunRetryPayload({ kind: "profile_update" }), null);

const lines = failedRunItems(
  [
    run("a", { followUp: { at: "", kind: "started", line: "Loki ran it on Codex." } }),
    run("b", { followUp: { at: "", kind: "stopped", line: "It failed twice." } }),
  ],
  (k) => k,
);
assert.equal(lines.length, 1, "a run that went again by itself is not a decision");
assert.match(lines[0]!.detail ?? "", /quota.*It failed twice\./);
console.log("run-follow-up: ok");
