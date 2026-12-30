/**
 * A throwaway HOME is not the agent loki-agent.service runs.
 * Run: npx tsx scripts/test/other-agent-home.ts
 */
import assert from "node:assert/strict";
import { agentTokenPath, sameAgentHome } from "../../desktop/src/main/other-agent";

assert.equal(sameAgentHome("/home/g", "/home/g", true), true);
assert.equal(sameAgentHome("/tmp/loki-remote-home.abc", "/home/g", false), false);
assert.equal(sameAgentHome("/tmp/loki-remote-home.abc", "/home/g", true), false);
assert.equal(sameAgentHome("/home/g", "/home/g", false), false);
assert.equal(agentTokenPath("/tmp/walk"), "/tmp/walk/.config/loki/loki-desktop-token");

console.log("other-agent-home: ok");
