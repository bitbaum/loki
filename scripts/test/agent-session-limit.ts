// The cloud builder keeps a limited number of agent sessions open
// (lib/agent-session-limit): 27 at once took every site down on 2026-11-11.
import assert from "node:assert/strict";
import {
  AGENT_MAX_OPEN_DEFAULT,
  BuilderFullError,
  agentLimitRefusal,
  agentMaxOpen,
  openAgentCount,
  quietSessions,
  QUIET_FREES_PLACE_MS,
} from "../../src/lib/agent-session-limit";
import { classifyExecutionFailure, parseLaneHold } from "../../src/lib/execution-status";
import { shellTabFromHex } from "../../src/lib/shell-session";

const shell = shellTabFromHex("deadbeef");
const tabs = (n: number): string[] => Array.from({ length: n }, (_, i) => `project-${i}`);

assert.equal(agentMaxOpen({}), AGENT_MAX_OPEN_DEFAULT);
// About 1 GiB a sealed session on a 15 GiB box shared with the sites.
assert.ok(AGENT_MAX_OPEN_DEFAULT <= 5, "the default leaves the sites their memory");
assert.equal(agentMaxOpen({ LOKI_AGENT_MAX_OPEN: "4" }), 4);
assert.equal(agentMaxOpen({ LOKI_AGENT_MAX_OPEN: "0" }), AGENT_MAX_OPEN_DEFAULT);
assert.equal(agentMaxOpen({ LOKI_AGENT_MAX_OPEN: "many" }), AGENT_MAX_OPEN_DEFAULT);

// Shells are counted by their own cap, not this one.
assert.equal(openAgentCount([...tabs(2), shell]), 2);

// Room left: allowed.
assert.equal(agentLimitRefusal({ channel: "cloud", tab: "new", openTabs: tabs(7), max: 8 }), null);
// Full: refused, in words that say what to do.
const refusal = agentLimitRefusal({ channel: "cloud", tab: "new", openTabs: tabs(8), max: 8 });
assert.match(refusal ?? "", /^8 agent sessions are already open on the cloud builder/);
// Nobody is asked to close anything: Loki parks an idle session itself, and
// this wording is what the queue holds the work on (scripts/test/session-index).
assert.doesNotMatch(refusal ?? "", /Close one/);
assert.match(refusal ?? "", /starts when one of them finishes/);
// Full of shells is not full of agents.
assert.equal(
  agentLimitRefusal({ channel: "cloud", tab: "new", openTabs: [...tabs(7), shell], max: 8 }),
  null,
);
// A tab that is already open is re-attached, not a ninth session.
assert.equal(
  agentLimitRefusal({ channel: "cloud", tab: "Project-3", openTabs: tabs(8), max: 8 }),
  null,
);
// A person's own computer is not limited.
assert.equal(agentLimitRefusal({ channel: "local", tab: "new", openTabs: tabs(30), max: 8 }), null);
assert.equal(agentLimitRefusal({ channel: null, tab: "new", openTabs: tabs(30), max: 8 }), null);
// Two finished sessions with unsaved files held both places for six hours
// (26 Dec 2026). Quiet ones take none; one at work, or just quiet, does.
{
  const now = Date.now();
  const long = now - QUIET_FREES_PLACE_MS;
  const quiet = quietSessions(now, [
    { tab: "project-0", lastActivityAt: long, atWork: false },
    { tab: "project-1", lastActivityAt: long, atWork: true },
    { tab: "project-2", lastActivityAt: long + 1_000, atWork: false },
    { tab: "project-3", atWork: false },
  ]);
  assert.deepEqual(quiet, ["project-0"]);
  const ask = (open: number, still: string[]) =>
    agentLimitRefusal({ channel: "cloud", tab: "new", openTabs: tabs(open), quiet: still, max: 2 });
  assert.equal(ask(2, ["Project-0", "project-1"]), null);
  assert.equal(ask(2, ["project-0"]), null);
  assert.ok(ask(2, []), "both at work: it waits");
  assert.ok(ask(3, ["project-0"]), "two others are at work");
  assert.ok(ask(AGENT_MAX_OPEN_DEFAULT, tabs(5)), "never more open than the machine holds");
}
console.log("✓ agent-session-limit");

// The queue holds the work by this code, never by the sentence (R85).
assert.equal(parseLaneHold(new BuilderFullError(refusal!).hold)?.reason, "live-full");
assert.equal(classifyExecutionFailure("builder-full"), "builder-full");
