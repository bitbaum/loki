/**
 * Programs a stopped job left running (PRD compute-continuity R958). The rules
 * on readings, then real processes: one whose starter has ended is closed by a
 * confirmed plan; one that something is connected to, and one whose starter
 * still runs, stay.
 *
 * Run: npx tsx scripts/test/forgotten-programs.ts
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { validateCommand } from "../../desktop/src/main/command-validator";
import { readCleanupAnswer } from "@/lib/machines/cleanup-answer";
import {
  CLEANUP_DEFAULTS,
  cleanupVerdict,
  type CleanupCandidate,
} from "@/lib/machines/cleanup-plan";
import {
  FORGOTTEN_AFTER_MS,
  argsOf,
  forgottenWords,
  isConnected,
  isHiddenBrowser,
  sanitizeForgotten,
  summariseForgotten,
} from "@/lib/machines/forgotten";

const HOUR = 3_600_000;
const now = Date.parse("2026-12-28T12:00:00Z");

// ── What counts ──────────────────────────────────────────────────────────────
const brave = "/nix/store/x-brave/opt/brave.com/brave/brave";
assert.ok(isHiddenBrowser(brave, [brave, "--headless=new", "--remote-debugging-port=0"]));
// As the real Brave has it in /proc: one line with spaces, not a list.
assert.ok(
  isHiddenBrowser(brave, argsOf(`${brave} --enable-features=A,B --headless=new --no-sandbox`)),
);
assert.ok(!isHiddenBrowser(brave, argsOf(`${brave} --type=gpu-process --headless=new`)));
assert.deepEqual(argsOf("node\0a.js\0"), ["node", "a.js"]);
assert.ok(isHiddenBrowser("/usr/lib/firefox/firefox", ["firefox", "-headless"]));
assert.ok(!isHiddenBrowser(brave, [brave]), "a browser with a window is somebody's");
assert.ok(!isHiddenBrowser(brave, [brave, "--type=renderer", "--headless=new"]), "only the whole");
assert.ok(!isHiddenBrowser("/usr/lib/libreoffice/soffice.bin", ["--headless"]));
assert.ok(!isHiddenBrowser("/bin/grep", ["grep", "--headless", "chrome"]));

const row = (local: string, state: string, inode: string) =>
  `   0: 0100007F:${local} 0100007F:D431 ${state} 00000000:00000000 00:00000000 00000000  1000 0 ${inode} 1`;
const listening = row("972D", "0A", "111");
assert.equal(isConnected(listening, new Set(["111"])), false);
assert.equal(isConnected(`${listening}\n${row("972D", "01", "222")}`, new Set(["111"])), true);
assert.equal(isConnected(`${listening}\n${row("0BB8", "01", "222")}`, new Set(["111"])), false);
assert.equal(isConnected(listening, new Set(["999"])), null, "it listens nowhere: not known");

const program = (over: Partial<CleanupCandidate> = {}): CleanupCandidate => ({
  id: "p",
  kind: "program",
  path: "Brave, running for 3 hours, 300 MB of memory",
  realPath: "123:456",
  bytes: null,
  lastUsedAt: new Date(now - 3 * HOUR).toISOString(),
  starterGone: true,
  connected: false,
  ...over,
});
const rules = { ...CLEANUP_DEFAULTS, allowedRoots: [], personalComputer: true, lokiFolders: [] };
const goes = (over?: Partial<CleanupCandidate>) => cleanupVerdict(program(over), rules, now).remove;
assert.equal(goes(), true);
for (const over of [
  { starterGone: false },
  { starterGone: undefined },
  { connected: true },
  { connected: undefined },
  { lastUsedAt: new Date(now - HOUR / 2).toISOString() },
  { lastUsedAt: "" },
])
  assert.equal(goes(over), false, JSON.stringify(over));

// ── What is said ─────────────────────────────────────────────────────────────
const one = { name: "Brave", memoryMb: 310.4, cpuHours: 0.02, startedAt: now - 3 * HOUR };
assert.equal(summariseForgotten([]), undefined);
assert.equal(
  forgottenWords(summariseForgotten([one])!, now),
  "A copy of Brave without a window has run for 3 hours and nothing uses it. It holds 310 MB of memory.",
);
const two = summariseForgotten([one, { ...one, name: "Chrome", cpuHours: 1 }])!;
assert.match(
  forgottenWords(two, now),
  /^2 browsers without a window run .* and used 1 hour of processor time\.$/,
);
assert.deepEqual(sanitizeForgotten(two), two);
assert.equal(sanitizeForgotten({ ...two, count: 0 }), undefined);
assert.equal(sanitizeForgotten({ ...two, since: "yesterday" }), undefined);

// ── Asking for it ────────────────────────────────────────────────────────────
const asked = validateCommand({ id: "c", type: "machine_cleanup", payload: { only: "program" } });
assert.ok(asked.ok && asked.command.type === "machine_cleanup");
assert.deepEqual(asked.command.payload, { only: "program" });

// ── Real processes ───────────────────────────────────────────────────────────
const until = async (what: string, is: () => boolean) => {
  for (let i = 0; i < 100 && !is(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(is(), what);
};
const alive = (pid: number) => {
  try {
    return !/^State:\s+Z/m.test(fs.readFileSync(`/proc/${pid}/status`, "utf8"));
  } catch {
    return false;
  }
};

async function real() {
  if (process.platform !== "linux") return;
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "loki-forgotten-")));
  process.env.HOME = home;
  const started: number[] = [];
  const { hiddenPrograms, isForgotten } = await import("../../desktop/src/main/forgotten-programs");
  const { planCleanup, runCleanup } = await import("../../desktop/src/main/machine-cleanup");
  try {
    // A program by a browser's name that listens, as a hidden browser does.
    const file = path.join(home, "headless_shell");
    fs.copyFileSync(process.execPath, file);
    fs.chmodSync(file, 0o755);
    const script = path.join(home, "listen.cjs");
    fs.writeFileSync(
      script,
      `const s=require("net").createServer(()=>{}).listen(0,"127.0.0.1",()=>require("fs").writeFileSync(process.argv[2],process.pid+" "+s.address().port))`,
    );
    const place = (name: string) => path.join(home, name);
    const readAt = async (name: string) => {
      await until(`${name} started`, () =>
        /^\d+ \d+$/.test(fs.existsSync(place(name)) ? fs.readFileSync(place(name), "utf8") : ""),
      );
      const [pid, port] = fs.readFileSync(place(name), "utf8").split(" ").map(Number);
      started.push(pid!);
      return { pid: pid!, port: port! };
    };
    // The shell ends at once: what it started belongs to nobody.
    for (const name of ["left", "used"])
      execFileSync("sh", [
        "-c",
        `"$0" "$1" "$2" --headless >/dev/null 2>&1 &`,
        file,
        script,
        place(name),
      ]);
    spawn(file, [script, place("wanted"), "--headless"], { stdio: "ignore" });
    const left = await readAt("left");
    const used = await readAt("used");
    const wanted = await readAt("wanted");
    const socket = net.connect(used.port, "127.0.0.1");
    await new Promise((done) => socket.once("connect", done));

    const later = () => Date.now() + FORGOTTEN_AFTER_MS + 60_000;
    const seen = (pid: number, at = Date.now()) => hiddenPrograms(at).find((p) => p.pid === pid)!;
    assert.equal(seen(wanted.pid).starterGone, false);
    assert.equal(seen(used.pid).connected, true);
    assert.equal(seen(left.pid).connected, false);
    assert.ok(seen(left.pid).memoryMb > 1);
    // Where the test itself runs inside a service, whose program it is cannot be told: it stays.
    const known = seen(left.pid).starterGone === true;
    assert.equal(isForgotten(seen(left.pid), Date.now()), false, "not in its first hour");
    assert.equal(isForgotten(seen(left.pid), later()), known);
    assert.equal(isForgotten(seen(used.pid), later()), false);

    const places = {
      home,
      worktrees: path.join(home, "none"),
      devRoot: null,
      personalComputer: true,
      podman: false,
    };
    const nothing = async () => ({ folders: [], working: false });
    const plan = await planCleanup(places, await nothing(), later, "program");
    const ours = plan.remove.filter((r) => /headless_shell/.test(r.path));
    assert.equal(ours.length, known ? 1 : 0);
    assert.ok(!JSON.stringify(plan).includes("--headless"), "how it was started stays here");
    const shown = readCleanupAnswer({ ok: true, text: JSON.stringify({ plan }) });
    assert.equal(shown.status, "plan");
    // On a computer with other forgotten browsers the plan names those too, and
    // a test closes nothing that it did not start.
    if (known && plan.remove.length === 1) {
      const done = await runCleanup(plan.id, places, nothing, later);
      assert.ok(done.ok && done.record.removed === 1 && done.record.left === 0);
      assert.equal(alive(left.pid), false, "it is closed");
      console.log("forgotten-programs: closed a real one");
    }
    assert.ok(alive(used.pid) && alive(wanted.pid), "what is used stays");
    socket.destroy();
  } finally {
    for (const pid of started) if (alive(pid)) process.kill(pid, "SIGKILL");
    fs.rmSync(home, { recursive: true, force: true });
  }
}

real().then(
  () => console.log("forgotten-programs: ok"),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
