// A voice never reads a working-folder name: a session that matches no
// registered project is "an unnamed session"; a lane tab speaks its project.
import assert from "node:assert/strict";
import { UNNAMED_SESSION, voiceProjectName } from "../../src/lib/voice/session-name";

const reg = ["Heidi", "orangecat"];
assert.equal(voiceProjectName("Heidi", reg), "Heidi");
assert.equal(voiceProjectName("heidi", reg), "Heidi");
assert.equal(voiceProjectName("Heidi~b1d5bd70", reg), "Heidi");
assert.equal(voiceProjectName("interesting-wescoff-5d67c4", reg), UNNAMED_SESSION);
assert.equal(voiceProjectName("unknown", reg), UNNAMED_SESSION);
assert.equal(voiceProjectName("anything", []), UNNAMED_SESSION);
console.log("voice-session-name: 6 passed");
