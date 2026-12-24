/**
 * A server without a screen joins an account with one command (R109).
 *
 * The published command is run as written, from a pipe, against a small stand-in
 * for the site: it checks the token, saves the agent and the token, and refuses
 * what would harm a computer that is already connected. Then the real agent file
 * is built and started, and what it sends is read: its own machine id and the
 * server role, no more.
 */
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { isServerRunner, roleOf } from "@/lib/machines/server-role";
import { MACHINE_ID_RE } from "@/lib/machines/identity";

const CLI = path.resolve("packages/agent/bin/loki-agent.js");
const cli = createRequire(import.meta.url)(CLI) as {
  parseArgs: (argv: string[]) => { command: string; token: string; baseUrl: string };
  unitText: (o: Record<string, unknown>) => string;
};

assert.equal(roleOf("server"), "server");
assert.equal(roleOf("anything"), null);
assert.equal(isServerRunner({ LOKI_RUNNER_AS: "desktop" }), false);

// The address is written into a systemd unit: nothing but an address.
assert.equal(
  cli.parseArgs(["", "", "init", "--base-url", "https://loki.example/"]).baseUrl,
  "https://loki.example",
);
for (const bad of ["https://x.ch\nExecStart=/bin/sh", 'https://x.ch"', "ftp://x.ch"])
  assert.throws(() => cli.parseArgs(["", "", "init", "--base-url", bad]));

const unit = {
  node: "/usr/bin/node",
  runner: "/root/r.mjs",
  baseUrl: "https://loki.example",
  home: "/root",
};
assert.match(
  cli.unitText({ ...unit, asRoot: true }),
  /LOKI_RUNNER_AS=server[\s\S]*WantedBy=multi-user\.target/,
);
assert.match(cli.unitText({ ...unit, asRoot: false }), /WantedBy=default\.target/);

type Seen = { path: string; query: URLSearchParams; body: Record<string, unknown> };

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "loki-agent-"));
  const agentFile = path.join(tmp, "agent.mjs");
  const built = spawnSync("node", ["scripts/build-agent-runner.mjs", agentFile], {
    encoding: "utf8",
  });
  assert.equal(built.status, 0, built.stderr);

  const seen: Seen[] = [];
  let claims = 0;
  let pairingOver = true;
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    let text = "";
    for await (const chunk of req) text += chunk;
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (url.pathname === "/api/agent/daemon") return res.end(fs.readFileSync(agentFile));
    // Added by a code: Loki says "waiting" once, then somebody said yes.
    if (url.pathname === "/api/agent/pair")
      return json(200, {
        code: "BCDF-2345",
        secret: "pair_x",
        page: `${base}/compute?add=code`,
        everySeconds: 0.05,
        forSeconds: 20,
      });
    if (url.pathname === "/api/agent/pair/claim") {
      assert.deepEqual(JSON.parse(text), { secret: "pair_x" });
      return json(
        200,
        ++claims < 2
          ? { state: "waiting" }
          : pairingOver
            ? { state: "over" }
            : { state: "added", token: "ck_good0123456789abcdef" },
      );
    }
    if (req.headers.authorization !== "Bearer ck_good0123456789abcdef") return json(401, {});
    if (url.pathname === "/api/agent/register") return json(200, { user: { name: "Anna" } });
    seen.push({ path: url.pathname, query: url.searchParams, body: text ? JSON.parse(text) : {} });
    json(200, { ok: true, command: null });
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const home = path.join(tmp, "home");
  // A stand-in for npm: this test does not reach the network.
  const bin = path.join(tmp, "bin");
  fs.mkdirSync(bin);
  fs.mkdirSync(home);
  fs.writeFileSync(path.join(bin, "npm"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
  const env = { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: home };
  const install = (...args: string[]) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const child = spawn(process.execPath, ["-", "init", "--base-url", base, ...args], {
        env: env as unknown as NodeJS.ProcessEnv,
      });
      let out = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (out += d));
      child.on("close", (code) => done({ code, out }));
      child.stdin.end(fs.readFileSync(CLI));
    });
  const tokenFile = path.join(home, ".config", "loki", "fleet-runner-token");

  try {
    const refused = await install("--token", "ck_bad", "--no-install");
    assert.equal(refused.code, 1, refused.out);
    assert.match(refused.out, /does not know this token/);
    assert.equal(fs.existsSync(tokenFile), false, "a refused token is not saved");

    // Without a token it shows a code. Nobody said yes: nothing is kept.
    const nobody = await install("--no-install");
    assert.equal(nobody.code, 1, nobody.out);
    assert.match(nobody.out, /BCDF-2345[\s\S]*add=code[\s\S]*code is over/);
    assert.equal(fs.existsSync(tokenFile), false);
    [claims, pairingOver] = [0, false];
    const byCode = await install("--no-install");
    assert.equal(byCode.code, 0, byCode.out);
    assert.equal(claims, 2, "it asks until the answer is there");
    assert.equal(fs.readFileSync(tokenFile, "utf8"), "ck_good0123456789abcdef");
    assert.doesNotMatch(byCode.out, /ck_|pair_/, "neither secret is shown");
    fs.rmSync(tokenFile);

    const ok = await install("--token", "ck_good0123456789abcdef", "--no-install");
    assert.equal(ok.code, 0, ok.out);
    assert.match(ok.out, /Token accepted for Anna/);
    assert.match(ok.out, /cannot open terminal sessions yet/);
    assert.equal(fs.readFileSync(tokenFile, "utf8"), "ck_good0123456789abcdef");
    assert.equal(fs.statSync(tokenFile).mode & 0o777, 0o600);

    const other = await install("--token", "ck_other", "--no-install");
    assert.equal(other.code, 1);
    assert.match(other.out, /already connected/);
    assert.equal(
      fs.readFileSync(tokenFile, "utf8"),
      "ck_good0123456789abcdef",
      "the kept connection is untouched",
    );

    // The agent as systemd starts it, without node-pty.
    const runner = path.join(home, ".local", "share", "loki-agent", "runner.mjs");
    let log = "";
    const child = spawn(process.execPath, [runner], {
      env: {
        ...env,
        LOKI_RUNNER_AS: "server",
        LOKI_WEB_URL: base,
      } as unknown as NodeJS.ProcessEnv,
    });
    child.stdout.on("data", (d) => (log += d));
    child.stderr.on("data", (d) => (log += d));
    const until = Date.now() + 90_000;
    const beat = () => seen.find((s) => s.path === "/api/control/runtime-state");
    const poll = () => seen.find((s) => s.path === "/api/control/commands");
    while (Date.now() < until && !(beat() && poll()) && child.exitCode === null)
      await new Promise((r) => setTimeout(r, 200));
    child.kill("SIGKILL");
    assert.ok(beat() && poll(), `the agent reports and asks for work:\n${log.slice(-2000)}`);
    assert.equal(beat()!.body.role, "server");
    assert.match(String(beat()!.body.machineId), MACHINE_ID_RE);
    assert.doesNotMatch(String(beat()!.body.runnerVersion), /^box/, "never the cloud builder");
    assert.equal(poll()!.query.get("role"), "server");
    assert.equal(poll()!.query.get("channel"), "local");
    assert.equal(poll()!.query.get("machine"), beat()!.body.machineId);
    assert.equal(log.includes("ck_good0123456789abcdef"), false, "the token is not in the log");
  } finally {
    server.close();
    server.closeAllConnections();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  console.log("agent-server-install: ok");
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
