/**
 * Viewer states: a blank track is not a picture, and each host result has
 * one plain screen. Also drives a fake portal through refused, timeout,
 * success, drop and reconnect.
 * Run: npx tsx scripts/test/remote-viewer-state.ts
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  nextViewerState,
  pictureIsLive,
  reconnectDelayMs,
} from "../../src/lib/remote-viewer-state";

assert.equal(pictureIsLive(0, 0), false);
assert.equal(pictureIsLive(1920, 1080), true);
assert.equal(nextViewerState("connecting", { type: "start" }), "connecting");
assert.equal(nextViewerState("connecting", { type: "host-waiting" }), "waiting-host");
assert.equal(nextViewerState("waiting-host", { type: "allowed" }), "connecting");
assert.equal(nextViewerState("connecting", { type: "frame" }), "view");
assert.equal(nextViewerState("connecting", { type: "connect-timeout" }), "no-picture");
assert.equal(nextViewerState("waiting-host", { type: "fail", reason: "declined" }), "declined");
assert.equal(nextViewerState("waiting-host", { type: "fail", reason: "timed-out" }), "timed-out");
assert.equal(nextViewerState("connecting", { type: "fail", reason: "locked" }), "locked");
assert.equal(nextViewerState("connecting", { type: "fail", reason: "ice-failed" }), "ice-failed");
assert.equal(nextViewerState("view", { type: "drop" }), "reconnecting");
assert.equal(nextViewerState("reconnecting", { type: "frame" }), "view");
assert.equal(nextViewerState("view", { type: "connect-timeout" }), "view");
assert.equal(reconnectDelayMs(1), 500);
assert.equal(reconnectDelayMs(2), 1000);
assert.equal(reconnectDelayMs(5), 8000);

const dir = mkdtempSync(join(tmpdir(), "loki-portal-"));
const fake = join(dir, "fake-portal.py");
writeFileSync(
  fake,
  `#!/usr/bin/env python3
import os, sys, json
mode = os.environ.get("LOKI_FAKE_PORTAL", "success")
if mode == "refused":
    sys.stdout.write("status declined\\n"); sys.exit(1)
if mode == "timeout":
    sys.stdout.write("status timed-out\\n"); sys.exit(1)
if mode == "drop":
    sys.stdout.write("ready " + json.dumps({"width": 1280, "height": 800}) + "\\n")
    sys.stdout.flush()
    sys.exit(0)
sys.stdout.write("ready " + json.dumps({"width": 1920, "height": 1080, "restore": "tok"}) + "\\n")
`,
);

function run(mode: string) {
  return spawnSync("python3", [fake], {
    encoding: "utf8",
    env: { ...process.env, LOKI_FAKE_PORTAL: mode },
  });
}

const refused = run("refused");
assert.match(refused.stdout, /status declined/);
assert.equal(nextViewerState("waiting-host", { type: "fail", reason: "declined" }), "declined");

const timed = run("timeout");
assert.match(timed.stdout, /status timed-out/);
assert.equal(nextViewerState("waiting-host", { type: "fail", reason: "timed-out" }), "timed-out");

const ok = run("success");
assert.match(ok.stdout, /"restore": "tok"/);
assert.equal(nextViewerState("connecting", { type: "frame" }), "view");

const dropped = run("drop");
assert.equal(dropped.status, 0);
assert.equal(nextViewerState("view", { type: "drop" }), "reconnecting");
assert.equal(nextViewerState("reconnecting", { type: "allowed" }), "connecting");
assert.equal(nextViewerState("connecting", { type: "frame" }), "view");

console.log("remote-viewer-state: ok");
