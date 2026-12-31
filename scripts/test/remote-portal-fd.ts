/**
 * Portal file descriptors must come from call_with_unix_fd_list_sync.
 * call_sync returns only a GVariant, and get_unix_fd_list on it raises.
 * Run: npx tsx scripts/test/remote-portal-fd.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const py = readFileSync("desktop/resources/remote-portal.py", "utf8");
assert.match(py, /call_with_unix_fd_list_sync/);
assert.doesNotMatch(py, /get_unix_fd_list/);
assert.doesNotMatch(py, /call_sync\([\s\S]{0,500}OpenPipeWireRemote/);
assert.doesNotMatch(py, /call_sync\([\s\S]{0,500}ConnectToEIS/);
// Frames are encoded in this process. A stock Kubuntu has GStreamer's Python
// binding and not gst-launch-1.0, nor the GstApp typelib.
assert.match(py, /pull-sample/);
assert.match(py, /extract_dup/);
assert.doesNotMatch(py, /require_version\("GstApp"/);
assert.match(py, /"probe"/);

const run = spawnSync("python3", ["scripts/test/remote-portal-fd.py"], { encoding: "utf8" });
assert.equal(run.status, 0, run.stderr || run.stdout);
assert.match(run.stdout, /remote-portal-fd: ok/);
assert.match(run.stdout, /remote-portal-capture: ok/);
console.log("remote-portal-fd: ok");
