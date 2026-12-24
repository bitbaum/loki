/**
 * A build that takes too much memory ends alone: the AI tool that started it
 * goes on and reads why (R137.6). On 23 Dec 2026 such a build took the whole
 * session with it.
 *
 * The second half starts a real process tree: a launch shell, a stand-in for
 * the AI tool, the shell it starts and a "build" that fills memory.
 *
 * Run: npx tsx scripts/test/command-guard.ts
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  ALLOWANCE_MARGIN_BYTES,
  commandGuardFiles,
  commandGuardPrefix,
  commandName,
  parseGuardEvent,
  parseHeld,
  SESSION_BUILD_ENV,
  sessionAllowanceBytes,
} from "@/lib/command-guard";
import { stopNotices } from "@/lib/session-notices";
import { sanitizeWarnedLanes, warnedLaneSentence } from "@/lib/agent-execution/box-watch";
import { allowancePass } from "../../desktop/src/main/command-allowance";

const GB = 1024 ** 3;
const MB = 1024 ** 2;

// ── What a session may hold ───────────────────────────────────────────────
const alone = {
  heldBytes: 1 * GB,
  roomBytes: 6 * GB,
  capBytes: 4.5 * GB,
  underPressure: false,
  limitBytes: 8 * GB,
  sessions: 1,
};
assert.equal(sessionAllowanceBytes(alone), 6 * GB, "what it holds, the room left, less a margin");
assert.equal(
  sessionAllowanceBytes({ ...alone, underPressure: true }),
  4.5 * GB,
  "a short machine holds it to its cap, before Loki would stop the session",
);
const crowded = { ...alone, limitBytes: 6 * GB, sessions: 2, roomBytes: 0.2 * GB };
assert.equal(
  sessionAllowanceBytes({ ...crowded, heldBytes: 5 * GB }),
  Math.round(5.2 * GB) - ALLOWANCE_MARGIN_BYTES,
  "the session that fills the builder has to give",
);
assert.equal(
  sessionAllowanceBytes({ ...crowded, heldBytes: 0.8 * GB }),
  2.5 * GB,
  "the small one beside it keeps an equal share",
);
assert.equal(sessionAllowanceBytes({ ...alone, roomBytes: null, limitBytes: null }), 4.5 * GB);

// ── What the files say ────────────────────────────────────────────────────
const now = Date.parse("2026-12-23T08:00:00Z");
const s = now / 1000;
assert.equal(parseHeld(`held=123456 at=${s - 5}`, now), 123456);
assert.equal(parseHeld(`held=123456 at=${s - 60}`, now), null, "an old figure is no figure");
assert.equal(parseHeld("", now), null);

assert.equal(commandName("node /w/node_modules/.bin/next build --debug"), "next build");
assert.equal(commandName("/usr/bin/node /opt/pnpm/bin/pnpm.cjs run build"), "pnpm run build");
assert.equal(commandName("npx tsx scripts/test/box-watch.ts"), "box-watch.ts");
assert.equal(commandName("curl https://x.test/?key=sk-abc --token sk-def"), "curl");
assert.equal(commandName("TOKEN=sk-abc node"), "node");

const line = `kind=stopped held=${7 * GB} limit=${6 * GB} at=${s} command=node /w/.bin/next build`;
const event = parseGuardEvent(line, now)!;
assert.deepEqual(event, {
  kind: "stopped",
  heldBytes: 7 * GB,
  limitBytes: 6 * GB,
  command: "next build",
  at: s,
});
assert.equal(parseGuardEvent(line, now + 10 * 60_000), null, "told once, not after a restart");

// ── What the person is told ───────────────────────────────────────────────
const warned = (why: "command-stopped" | "command-near-limit") => ({
  tab: "loki~447ddf4d",
  why,
  heldBytes: event.heldBytes,
  capBytes: event.limitBytes,
  command: event.command,
  at: new Date(now).toISOString(),
});
const [notice] = stopNotices([warned("command-stopped")], now);
assert.equal(notice!.title, "Loki: next build was stopped for memory");
assert.match(notice!.line, /The session is still open/);
assert.match(
  stopNotices([warned("command-near-limit")], now)[0]!.title,
  /next build may be stopped/,
);
assert.match(
  warnedLaneSentence(warned("command-near-limit")),
  /the command is stopped, not the session/,
);

// ── The builder's half ────────────────────────────────────────────────────
{
  const home = mkdtempSync(join(tmpdir(), "command-allowance-"));
  const files = commandGuardFiles(home, "loki~447ddf4d");
  const told = new Map<string, number>();
  const machine = { memTotalBytes: 15 * GB, memAvailableBytes: 9 * GB, psiSomeAvg10: 0 };
  // As on 23 Dec: the builder's own limit had room, the group's did not.
  const levels = [
    { limitBytes: 7 * GB, heldBytes: 2 * GB },
    { limitBytes: 6 * GB, heldBytes: 4 * GB },
  ];
  const pass = (at: number) =>
    allowancePass({ tabs: ["loki~447ddf4d"], home, env: {}, told, now: at, levels, machine });
  try {
    assert.deepEqual(pass(now), [], "nothing is written before the session says what it holds");
    assert.equal(existsSync(files.limit), false);
    mkdirSync(dirname(files.held), { recursive: true });
    writeFileSync(files.held, `held=${4 * GB} at=${s}\n`);
    pass(now);
    assert.equal(readFileSync(files.limit, "utf8"), `limit=${5 * GB} at=${s}\n`);
    writeFileSync(files.event, `${line}\n`);
    const [first] = pass(now);
    assert.deepEqual([first?.why, first?.command], ["command-stopped", "next build"]);
    assert.deepEqual(sanitizeWarnedLanes([first]), [first], "the heartbeat keeps all of it");
    assert.deepEqual(pass(now + 5_000), [], "one stop is told once");
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}

// ── A real tree ───────────────────────────────────────────────────────────
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, ready: () => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  while (!ready()) {
    assert.ok(Date.now() < end, `waited ${ms / 1000}s for: ${what}`);
    await wait(100);
  }
}

async function realTree() {
  const home = mkdtempSync(join(tmpdir(), "command-guard-"));
  const files = commandGuardFiles(home, "loki~test");
  const out = join(home, "result.txt");
  const alive = join(home, "alive.txt");
  // Grows by 100 MB every 100 ms and would never stop by itself. Far past the
  // limit: a CI machine's /proc has every process on it, so what else runs
  // there moves the sum the guard sees.
  writeFileSync(
    join(home, "build.js"),
    `const a=[];setInterval(()=>{if(a.length<24)a.push(Buffer.alloc(${100 * MB},1))},100);`,
  );
  // The AI tool: starts one command through a shell, as they all do, keeps
  // what the command printed, and lives on.
  writeFileSync(
    join(home, "agent.js"),
    `const {spawn}=require("child_process"),fs=require("fs");
     const start=()=>{
       // The output goes to a file, as Claude Code does it.
       const log=fs.openSync(${JSON.stringify(out + ".part")},"a");
       const c=spawn("bash",["-c","node ${home}/build.js build; echo ended with $?"],{stdio:["ignore",log,log]});
       c.on("close",()=>fs.renameSync(${JSON.stringify(out + ".part")},${JSON.stringify(out)}));
     };
     // Only once the session has its allowance, or it could outgrow it first.
     const t=setInterval(()=>{if(fs.existsSync(${JSON.stringify(files.limit)})){clearInterval(t);start()}},100);
     setInterval(()=>fs.writeFileSync(${JSON.stringify(alive)},String(Date.now())),200);`,
  );
  const shell = spawn(
    "bash",
    ["-c", `${commandGuardPrefix(files, 1, 300 * MB)}node ${home}/agent.js; true`],
    { stdio: "ignore", detached: true },
  );
  try {
    await until("the guard says what the session holds", () => existsSync(files.held));
    // The builder's half: this much more than it holds now.
    const held = () => parseHeld(readFileSync(files.held, "utf8"), Date.now()) ?? 0;
    mkdirSync(dirname(files.limit), { recursive: true });
    writeFileSync(files.limit, `limit=${Math.max(held(), 200 * MB) + 450 * MB} at=0\n`);
    await until("the command has ended", () => existsSync(out));
    const printed = readFileSync(out, "utf8");
    assert.match(printed, /\[Loki\] Stopped this command: the session held/);
    assert.match(printed, /ended with (143|137)/, "the shell of the command goes on");
    await until("the stop is written down", () => {
      const e =
        existsSync(files.event) && parseGuardEvent(readFileSync(files.event, "utf8"), Date.now());
      return Boolean(e && e.kind === "stopped" && e.command === "build build");
    });
    // Only a beat written after this moment counts. Asked again until one
    // lands: a single read can meet the file while it is being rewritten.
    const from = Date.now();
    await until("the AI tool is still running", () => Number(readFileSync(alive, "utf8")) > from);
    assert.equal(shell.exitCode, null, "and so is the session");
  } finally {
    try {
      process.kill(-shell.pid!, "SIGKILL");
    } catch {
      /* gone */
    }
    await wait(300);
    rmSync(home, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** A project's own numbers win; without them a build gets one worker. */
async function buildEnv() {
  const run = (env: Record<string, string>) =>
    new Promise<string>((resolve) => {
      let o = "";
      const p = spawn(
        "bash",
        ["-c", `${SESSION_BUILD_ENV}echo "$NODE_OPTIONS|$CIRCLE_NODE_TOTAL"`],
        {
          env: { PATH: process.env.PATH ?? "", ...env } as NodeJS.ProcessEnv,
        },
      );
      p.stdout.on("data", (d) => (o += d));
      p.on("close", () => resolve(o.trim()));
    });
  assert.equal(await run({}), "--max-old-space-size=3072|2");
  assert.equal(await run({ NODE_OPTIONS: "--inspect", CIRCLE_NODE_TOTAL: "5" }), "--inspect|5");
}

async function main() {
  await buildEnv();
  if (existsSync("/proc/self/stat")) await realTree();
  else console.log("command-guard: no /proc here, the real tree is not run");
  console.log("command-guard: ok");
}
void main();
