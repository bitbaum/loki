// The watchdog's sentences name an AI tool the way a person reads it
// (lib/prd-build/tool-name). Seen in the running app on 11 Dec 2026:
// "resumed on claude on Loki Cloud".
import assert from "node:assert/strict";
import { aiToolName } from "../../src/lib/prd-build/tool-name";
import { planPrdWatch } from "../../src/lib/prd-build/watch-run";

assert.equal(aiToolName("claude"), "Claude Code");
assert.equal(aiToolName("Claude Code"), "Claude Code", "a name stays a name");
assert.equal(
  aiToolName("some-new-tool"),
  "some-new-tool",
  "an unknown id is not given a made-up name",
);
assert.equal(typeof planPrdWatch, "function");
console.log("prd-tool-name: ok");
