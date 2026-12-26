/**
 * The server Loki ships waits longer than Caddy before it drops an idle
 * connection, so a write sent after a pause is not lost as an empty 502. Runs
 * on the server.js text of the Next version installed here, so an upgrade that
 * changes it fails this test before it fails a deploy.
 *
 * Run: npx tsx scripts/test/keep-alive-default.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { KEEP_ALIVE_MS, withKeepAlive } from "../keep-alive-default.mjs";

const CADDY_KEEPS_IDLE_MS = 120_000;
const ASK = "POST / HTTP/1.1\r\nHost: x\r\nContent-Length: 0\r\n\r\n";

/** What the shipped server.js would set, read from its own line. */
function setting(source: string, env: Record<string, string>): number {
  const line = /let keepAliveTimeout = (.+)/.exec(source)?.[1];
  assert.ok(line, "server.js sets keepAliveTimeout");
  return new Function("process", `return ${line}`)({ env }) as number;
}

/** Answers to two POSTs on one connection with a pause between them, as Caddy sends them. */
function answersAfterPause(keepAliveMs: number | null): Promise<number> {
  return new Promise((resolve) => {
    const server = http.createServer((_, res) => res.end("ok"));
    if (keepAliveMs) server.keepAliveTimeout = keepAliveMs;
    server.listen(0, "127.0.0.1", () => {
      let answers = 0;
      const { port } = server.address() as net.AddressInfo;
      const c = net.connect(port, "127.0.0.1", () => c.write(ASK));
      c.on("error", () => undefined);
      c.on("data", (d) => (answers += String(d).split("HTTP/1.1 200").length - 1));
      setTimeout(() => !c.destroyed && c.write(ASK), 7_500);
      setTimeout(() => {
        c.destroy();
        server.close();
        resolve(answers);
      }, 8_000);
    });
  });
}

async function main() {
  const next = fs.readFileSync("node_modules/next/dist/build/utils.js", "utf8");
  assert.ok(Number.isNaN(setting(next, {})), "without the change Node's own 5 s applies");

  const shipped = withKeepAlive(next);
  assert.equal(setting(shipped, {}), KEEP_ALIVE_MS);
  assert.ok(KEEP_ALIVE_MS > CADDY_KEEPS_IDLE_MS, "Caddy is always the one that hangs up");
  assert.equal(setting(shipped, { KEEP_ALIVE_TIMEOUT: "9000" }), 9000, "the environment wins");
  assert.equal(withKeepAlive(shipped), shipped, "a second run changes nothing");
  assert.throws(() => withKeepAlive("startServer({})"), /no longer reads/);

  const others = fs.readFileSync("scripts/hetzner/launch.sh.tmpl", "utf8");
  assert.match(others, new RegExp(`KEEP_ALIVE_TIMEOUT:-${KEEP_ALIVE_MS}\\}`), "one number for all");
  assert.match(fs.readFileSync("scripts/deploy-local.sh", "utf8"), /keep-alive-default\.mjs"/);

  const [lost, kept] = await Promise.all([
    answersAfterPause(null),
    answersAfterPause(KEEP_ALIVE_MS),
  ]);
  assert.equal(lost, 1, "negative control: with Node's own limit the second POST is lost");
  assert.equal(kept, 2, "a POST after a pause is answered");
  console.log("keep-alive-default: ok");
}
void main();
