#!/usr/bin/env node
/**
 * @loki/agent: add a Linux server without a screen to a Loki account.
 *
 *   curl -fsSL https://loki.orangecat.ch/api/agent/install | node - init
 *
 * init shows a code to type in Loki (or takes --token ck_...), downloads the agent (one file, /api/agent/daemon) and
 * keeps it running as a systemd service. The server then has its own line
 * under Compute with its real readings, and takes only work sent to it by name.
 * A computer with a screen uses Loki Desktop instead (/download).
 *
 * Plain Node, no dependencies: it is read from a pipe on a bare server.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const DEFAULT_BASE_URL = "https://loki.orangecat.ch";
const SERVICE = "loki-agent";
const NODE_PTY = "node-pty@1.1.0";
const NODE_MIN = 20;

function paths(home = os.homedir()) {
  const dir = path.join(home, ".local", "share", "loki-agent");
  return {
    dir,
    runner: path.join(dir, "runner.mjs"),
    // The one place the runner reads its token (desktop/src/main/token-store).
    token: path.join(home, ".config", "loki", "fleet-runner-token"),
    systemUnit: `/etc/systemd/system/${SERVICE}.service`,
    userUnit: path.join(home, ".config", "systemd", "user", `${SERVICE}.service`),
  };
}

function parseArgs(argv) {
  const args = {
    command: argv[2] || "help",
    token: "",
    baseUrl: DEFAULT_BASE_URL,
    install: true,
    replace: false,
  };
  if (args.command === "--help") args.command = "help";
  for (let i = 3; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--token" && argv[i + 1]) args.token = argv[++i];
    else if (a === "--base-url" && argv[i + 1]) args.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (a === "--no-install") args.install = false;
    else if (a === "--replace" || a === "--repair") args.replace = true;
    else if (a !== "--install") throw new Error(`Unknown option: ${a}`);
  }
  // Written into a systemd unit: an address and nothing else.
  if (!/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(args.baseUrl))
    throw new Error("--base-url must be an address such as https://loki.orangecat.ch");
  return args;
}

/** The systemd unit. As root it is a system service, else the person's own. */
function unitText({ node, runner, baseUrl, home, asRoot }) {
  const quoted = (s) => `"${s.replace(/(["\\])/g, "\\$1").replace(/%/g, "%%")}"`;
  return `[Unit]
Description=Loki agent (this server, on your Loki account)
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${quoted(node)} ${quoted(runner)}
Environment=${quoted(`HOME=${home}`)}
Environment=${quoted(`PATH=${path.dirname(node)}:${home}/.local/bin:/usr/local/bin:/usr/bin:/bin`)}
Environment="LOKI_RUNNER_AS=server"
Environment="LOKI_BOX_PREPARE=true"
Environment="LOKI_WEB_URL=${baseUrl}"
Restart=always
RestartSec=15

[Install]
WantedBy=${asRoot ? "multi-user.target" : "default.target"}
`;
}

const isRoot = () => typeof process.getuid === "function" && process.getuid() === 0;
const systemctl = (args, options = {}) =>
  spawnSync("systemctl", [...(isRoot() ? [] : ["--user"]), ...args], {
    encoding: "utf8",
    ...options,
  });

const postJson = (url, body) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** Show a code, wait until its person typed it in Loki, and get this machine's
 *  own token. The token is never shown. */
async function pair(baseUrl) {
  const started = await postJson(`${baseUrl}/api/agent/pair`, { name: os.hostname(), pair: true });
  if (!started.ok) {
    const said = await started.json().catch(() => ({}));
    throw new Error(said.error || `Loki gave no code (HTTP ${started.status}).`);
  }
  const { code, secret, page, everySeconds, forSeconds } = await started.json();
  console.log(`\n  Code: ${code}\n\nType it in Loki: ${page}\nWaiting for your yes…`);
  const until = Date.now() + forSeconds * 1000;
  while (Date.now() < until) {
    await new Promise((r) => setTimeout(r, everySeconds * 1000));
    // One answer lost on the way is not the end: ask again.
    const res = await postJson(`${baseUrl}/api/agent/pair/claim`, { secret }).catch(() => null);
    if (!res || !res.ok) continue;
    const answer = await res.json();
    if (answer.state === "added") return answer;
    if (answer.state === "over") break;
  }
  throw new Error("The code is over. Run the command again for a new one.");
}

async function verifyToken(baseUrl, token) {
  const res = await fetch(`${baseUrl}/api/agent/register`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401)
    throw new Error("Loki does not know this token. Run the command again with --replace.");
  if (!res.ok) throw new Error(`Loki did not answer the token check (HTTP ${res.status}).`);
  return res.json();
}

async function downloadRunner(baseUrl, file) {
  const res = await fetch(`${baseUrl}/api/agent/daemon`);
  if (!res.ok) throw new Error(`The agent could not be downloaded (HTTP ${res.status}).`);
  const body = await res.text();
  if (!body.startsWith("// Loki agent "))
    throw new Error("The download is not the Loki agent. Nothing was installed.");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.new`, body);
  fs.renameSync(`${file}.new`, file);
  return body.slice("// Loki agent ".length, body.indexOf("\n")).trim();
}

/** Terminals need node-pty, which is compiled on Linux. Without it the server
 *  still reports; it only cannot open a session. */
function installTerminalSupport(dir) {
  fs.writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name: "loki-agent-runtime", private: true }, null, 2)}\n`,
  );
  const r = spawnSync("npm", ["install", "--no-audit", "--no-fund", "--omit=dev", NODE_PTY], {
    cwd: dir,
    stdio: ["ignore", "ignore", "pipe"],
    encoding: "utf8",
  });
  return !r.error && r.status === 0;
}

function saveToken(file, token) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, token, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

function startService(p, baseUrl) {
  const asRoot = isRoot();
  const file = asRoot ? p.systemUnit : p.userUnit;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    unitText({ node: process.execPath, runner: p.runner, baseUrl, home: os.homedir(), asRoot }),
  );
  if (!asRoot) {
    // Without this a person's own service stops when they log out.
    const linger = spawnSync("loginctl", ["enable-linger", os.userInfo().username]);
    if (linger.error || linger.status !== 0)
      console.warn(
        "! The agent will stop when you log out. To keep it on: sudo loginctl enable-linger $USER",
      );
  }
  for (const args of [["daemon-reload"], ["enable", SERVICE], ["restart", SERVICE]]) {
    const r = systemctl(args);
    if (r.error || r.status !== 0)
      throw new Error(
        `systemd refused "${args.join(" ")}": ${(r.stderr || String(r.error || "")).trim()}`,
      );
  }
}

const installedUnit = (p) => [p.systemUnit, p.userUnit].find((f) => fs.existsSync(f)) || null;

async function init(args) {
  if (process.platform !== "linux")
    throw new Error(`This is for Linux servers. For this computer: ${args.baseUrl}/download`);
  if (Number(process.versions.node.split(".")[0]) < NODE_MIN)
    throw new Error(`Node ${NODE_MIN} or newer is needed; this is ${process.versions.node}.`);
  const p = paths();
  if (args.token && !args.token.startsWith("ck_"))
    throw new Error("An agent token starts with ck_.");

  // A computer that already runs Loki keeps its connection unless asked.
  const kept = fs.existsSync(p.token) ? fs.readFileSync(p.token, "utf8").trim() : "";
  if (kept && kept !== args.token && !installedUnit(p) && !args.replace)
    throw new Error(
      `This computer is already connected to Loki (${p.token}). Add --replace to connect it again.`,
    );

  // The same command again is an update: it keeps the connection it has.
  const paired =
    args.token || (kept && !args.replace ? kept : "") ? null : await pair(args.baseUrl);
  const token = args.token || (kept && !args.replace ? kept : "") || paired.token;
  if (paired && paired.machineId && paired.machineKey) {
    const dir = path.join(os.homedir(), ".loki");
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(dir, "machine-id"), `${paired.machineId}\n`, { mode: 0o600 });
    fs.writeFileSync(path.join(dir, "machine-key"), `${paired.machineKey}\n`, { mode: 0o600 });
  }
  const profile = await verifyToken(args.baseUrl, token);
  console.log(`✓ Token accepted for ${(profile.user && profile.user.name) || "your account"}`);
  const version = await downloadRunner(args.baseUrl, p.runner);
  console.log(`✓ Agent ${version} saved in ${p.dir}`);
  saveToken(p.token, token);
  if (installTerminalSupport(p.dir)) console.log("✓ Terminal sessions can be opened here");
  else
    console.warn(
      "! This server will report, but cannot open terminal sessions yet: they need build tools.\n" +
        "  Install them (sudo apt install -y build-essential python3) and run this command again.",
    );

  if (!args.install) {
    console.log(
      `\nNot started (--no-install). To run it: LOKI_RUNNER_AS=server LOKI_WEB_URL=${args.baseUrl} node ${p.runner}`,
    );
    return;
  }
  startService(p, args.baseUrl);
  await new Promise((r) => setTimeout(r, 3000));
  if (systemctl(["is-active", SERVICE]).stdout.trim() !== "active")
    throw new Error(`The agent stopped right after it started. Its log: ${logCommand()}`);
  console.log(`✓ Running, and it starts with the server`);
  console.log(`\n${os.hostname()} is now under Compute: ${args.baseUrl}/compute`);
  console.log("Run the same command again to update it.");
}

const logCommand = () => `journalctl ${isRoot() ? "" : "--user "}-u ${SERVICE} -n 50`;

function status() {
  if (!installedUnit(paths())) {
    console.log("The Loki agent is not installed on this server.");
    process.exitCode = 1;
    return;
  }
  const state = (systemctl(["is-active", SERVICE]).stdout || "").trim() || "unknown";
  console.log(state === "active" ? "The Loki agent is running." : `The Loki agent is ${state}.`);
  console.log(`Its log: ${logCommand()}`);
  if (state !== "active") process.exitCode = 1;
}

function uninstall() {
  const p = paths();
  const unit = isRoot() ? p.systemUnit : p.userUnit;
  if (!fs.existsSync(unit)) {
    console.log("The Loki agent is not installed for this user. Nothing was changed.");
    return;
  }
  systemctl(["disable", "--now", SERVICE]);
  fs.rmSync(unit);
  systemctl(["daemon-reload"]);
  fs.rmSync(p.dir, { recursive: true, force: true });
  fs.rmSync(p.token, { force: true });
  console.log("The Loki agent is removed. Revoke its token in Settings → Agent tokens.");
}

function help() {
  console.log(`Add a Linux server to your Loki account.

  init        Show a code to type in Loki, install the agent and keep it running
  status      Say whether it runs
  uninstall   Stop it and remove its files

  --token <ck_…>     Use an agent token (Settings → Agent tokens) instead of a code
  --base-url <url>   Your Loki (default ${DEFAULT_BASE_URL})
  --no-install       Download only, start nothing
  --replace          Connect a computer that is already connected again, with a new code or token
  --repair           Ask for a new machine key by code, for a computer that is already connected

  curl -fsSL ${DEFAULT_BASE_URL}/api/agent/install | node - init`);
}

async function main() {
  const args = parseArgs(process.argv);
  const run = { init: () => init(args), status, uninstall, help }[args.command];
  if (!run) {
    help();
    throw new Error(`Unknown command: ${args.command}`);
  }
  await run();
}

// Read from a pipe there is no main module; loaded by a test there is one.
if (!require.main || require.main === module) {
  main().catch((err) => {
    console.error(`✗ ${err.message || err}`);
    process.exit(1);
  });
}

if (typeof module !== "undefined") module.exports = { parseArgs, unitText, paths };
