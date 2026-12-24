// A session's /tmp can outlive its container, and is cleared away two weeks
// after it was made (R67).
import assert from "node:assert/strict";
import {
  SESSION_TMP_KEEP_MS,
  keepsSessionTmp,
  oldSessionTmpVolumes,
  sessionTmpVolume,
  sweepSessionTmp,
} from "../../src/lib/agent-execution/session-tmp";

async function main() {
  assert.equal(keepsSessionTmp({}), false, "off until it was tried on the server");
  assert.equal(keepsSessionTmp({ LOKI_SESSION_TMP: " Keep " }), true);
  assert.equal(keepsSessionTmp({ LOKI_SESSION_TMP: "1" }), false);

  const now = Date.parse("2026-12-24T12:00:00Z");
  const old = new Date(now - SESSION_TMP_KEEP_MS - 1000).toISOString();
  const list = JSON.stringify([
    { Name: sessionTmpVolume("fc-ws-old"), CreatedAt: old },
    { Name: sessionTmpVolume("fc-ws-new"), CreatedAt: new Date(now).toISOString() },
    { Name: sessionTmpVolume("fc-ws-undated") },
    { Name: "somebody-elses", CreatedAt: old },
    null,
  ]);
  assert.deepEqual(oldSessionTmpVolumes(list, now), ["loki-tmp-fc-ws-old"]);
  assert.deepEqual(oldSessionTmpVolumes("not json", now), []);

  const ran: string[] = [];
  await sweepSessionTmp(async (_cmd, args) => {
    ran.push(args.join(" "));
    return { ok: true, stdout: list };
  }, now);
  assert.deepEqual(ran, ["volume ls --format json", "volume rm loki-tmp-fc-ws-old"], "no force");
  console.log("session-tmp: ok");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
