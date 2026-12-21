/**
 * /terminal says whose cloud builder is off.
 *
 * QA's seat (2026-11-12) read "Cloud sessions are offline", and at 1366
 * "Cloud runner offline", while the fleet's runner was up. Presence is read
 * per account (docs/architecture/private-builders.md): the seat's own cloud
 * builder was what was off. The words now say which: this account's own
 * builder, or a runner this account cannot see at all.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { cloudBuilderScope } from "../../src/lib/cloud-builder-scope";
import { EXECUTOR_COPY } from "../../src/config/executor-copy";

process.env.LOKI_OPERATOR_USER_ID = "00000000-0000-4000-8000-0000000000aa";
assert.equal(cloudBuilderScope({ id: "00000000-0000-4000-8000-0000000000aa" }), "fleet");
assert.equal(
  cloudBuilderScope({ id: "00000000-0000-4000-8000-0000000000bb", privateBuilder: true }),
  "private",
);
assert.equal(
  cloudBuilderScope({ id: "00000000-0000-4000-8000-0000000000bb", privateBuilder: false }),
  "none",
);
assert.equal(cloudBuilderScope(null), "none");

assert.match(EXECUTOR_COPY.terminal.cloudPrivateOfflineHint, /This account's own cloud builder/);
// Whose it is not, and the way that works today (the 2026-12 redesign's
// words, sheet k-terminal-nocloud): never "offline", which it is not.
assert.match(
  EXECUTOR_COPY.terminal.cloudNotYoursHint,
  /^Loki Cloud is not part of your account yet\./,
);
assert.match(EXECUTOR_COPY.terminal.cloudNotYoursHint, /Loki Desktop/);
assert.doesNotMatch(EXECUTOR_COPY.terminal.cloudNotYoursHint, /offline|cloud runner/i);
assert.doesNotMatch(EXECUTOR_COPY.builder.ownCloudOffline, /^Cloud runner offline$/);

const read = (p: string) => fs.readFileSync(p, "utf8");
const presence = read("src/app/api/builder/presence/route.ts");
assert.match(presence, /cloudScope: user \? cloudBuilderScope\(user\) : null/);

const chrome = read("src/components/terminal/TerminalSurfaceChrome.tsx");
// The empty terminal's words live in TerminalEmpty since 7 Dec 2026.
const empty = read("src/components/terminal/TerminalEmpty.tsx");
assert.match(
  empty,
  /presence\.cloudScope === "private"\)\s*return EXECUTOR_COPY\.terminal\.cloudPrivateOfflineHint/,
  "the empty terminal names this account's own builder",
);
assert.match(empty, /cloudScope === "none"\) return EXECUTOR_COPY\.terminal\.cloudNotYoursHint/);
assert.match(chrome, /label: EXECUTOR_COPY\.builder\.ownCloudOffline/, "the chip too");

// Not allowed on the cloud is gated, never "offline", even before open-tabs answers.
const tabs = read("src/components/terminal/use-terminal-tabs.ts");
assert.match(tabs, /presence\.cloudBuilderAllowed === false/);
assert.match(tabs, /const offline = connected === false && tabs\.length === 0 && !gatedMessage;/);

console.log("terminal-whose-runner ok");
