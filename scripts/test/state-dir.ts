/**
 * No test writes into the live list of ended sessions (R137.3): every test
 * that loads the code which writes it takes a folder of its own first.
 *
 * Run: npx tsx scripts/test/state-dir.ts
 */
import { testStateDir } from "./lib/state-dir";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { recordSessionEnd } from "../../desktop/src/main/session-ends";
import { testEnv } from "./lib/test-env";

const live = path.join(os.homedir(), ".loki", "session-ends.json");
const read = (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null);

const before = read(live);
recordSessionEnd({ tab: "state-dir-test~00000000", why: "crash", exitCode: 1 });
assert.equal(read(live), before, "the live list is as it was");
assert.match(read(path.join(testStateDir, "session-ends.json"))!, /state-dir-test/);
assert.equal(testEnv({ PATH: process.env.PATH }).LOKI_STATE_DIR, testStateDir);

const WRITERS =
  /desktop\/src\/main\/(session-ends|pty-runtime|box-watch|session-heal|poller|pusher|run-progress|tab-memory|machine-info|tool-updates)["']/;
const dir = path.join(process.cwd(), "scripts", "test");
const loose = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".ts") && f !== "state-dir.ts")
  .filter((f) => {
    const text = fs.readFileSync(path.join(dir, f), "utf8");
    return WRITERS.test(text) && !text.includes('"./lib/state-dir"');
  });
assert.deepEqual(loose, [], 'start these tests with import "./lib/state-dir"');
console.log("state-dir: ok");
