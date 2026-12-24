// A session's /tmp outlives its container, is only its own, and is cleared
// away a week after its last use (R67).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  SESSION_TMP_KEEP_MS,
  prepareSessionTmp,
  sessionTmpRoot,
  sweepSessionTmp,
} from "../../src/lib/agent-execution/session-tmp";

const base = fs.mkdtempSync(path.join(os.tmpdir(), "loki-session-tmp-test-"));
try {
  assert.ok(!sessionTmpRoot(1000).startsWith(os.homedir()), "outside the home sessions share");

  const root = path.join(base, "root");
  const dir = prepareSessionTmp("fc-ws-abc", root)!;
  assert.equal(dir, path.join(root, "fc-ws-abc"));
  assert.equal(fs.statSync(dir).mode & 0o077, 0, "for its owner only");
  fs.mkdirSync(path.join(dir, "work"));
  fs.writeFileSync(path.join(dir, "work", "unsaved.ts"), "kept");
  fs.writeFileSync(path.join(dir, ".X99-lock"), "12");
  assert.equal(prepareSessionTmp("fc-ws-abc", root), dir);
  assert.equal(fs.readFileSync(path.join(dir, "work", "unsaved.ts"), "utf8"), "kept");
  assert.ok(!fs.existsSync(path.join(dir, ".X99-lock")), "an old display does not block a new one");

  for (const bad of ["..", ".", "a/b", "", "../x"])
    assert.equal(prepareSessionTmp(bad, root), null, bad);
  const elsewhere = path.join(base, "elsewhere");
  fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere, path.join(root, "fc-ws-link"));
  assert.equal(prepareSessionTmp("fc-ws-link", root), null, "never a link to somewhere else");

  const later = Date.now() + SESSION_TMP_KEEP_MS + 60_000;
  assert.deepEqual(sweepSessionTmp([], Date.now(), root), [], "used today: kept");
  assert.deepEqual(
    sweepSessionTmp(["fc-ws-abc-1f2e3d"], later, root).includes("fc-ws-abc"),
    false,
    "a session that is still open keeps its folder, however old",
  );
  assert.ok(sweepSessionTmp([], later, root).includes("fc-ws-abc"));
  assert.ok(!fs.existsSync(dir));
  assert.ok(fs.existsSync(elsewhere), "a link is removed, not what it points at");
  assert.deepEqual(sweepSessionTmp([], later, path.join(base, "none")), []);
} finally {
  fs.rmSync(base, { recursive: true, force: true });
}
console.log("session-tmp: ok");
