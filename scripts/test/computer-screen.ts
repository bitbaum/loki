/**
 * The computer's own screen in Loki (lib/computer-screen): watched while
 * someone looks, pressed only when the person at the computer allowed it,
 * and nothing a phone sends can become a command on the computer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  captureSize,
  frameToScreen,
  parseScreenInput,
  SCREEN_MAX_SIDE,
  SCREEN_OFF_WORDS,
  SCREEN_TEXT_MAX,
  xdotoolCalls,
  ydotoolCalls,
} from "../../src/lib/computer-screen";
import { screenChannel } from "../../src/lib/computer-screen-bus";
import { validateCommand } from "../../desktop/src/main/command-validator";
import { FLEET_RUNNER_COMMAND_TYPES } from "../../src/lib/pending-command-contract";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const src = (p: string) => readFileSync(p, "utf8");

check("only a point, an allowed key, text or a scroll gets through", () => {
  assert.deepEqual(parseScreenInput({ kind: "tap", x: 10.4, y: 20.6 }), {
    ok: true,
    input: { kind: "tap", x: 10, y: 21, button: "left" },
  });
  assert.equal(parseScreenInput({ kind: "tap", x: -1, y: 2 }).ok, false);
  assert.equal(parseScreenInput({ kind: "key", key: "Return" }).ok, true);
  assert.equal(parseScreenInput({ kind: "key", key: "ctrl+alt+Delete" }).ok, false);
  assert.equal(parseScreenInput({ kind: "key", key: "super" }).ok, false);
  assert.equal(parseScreenInput({ kind: "run", cmd: "rm" }).ok, false);
  assert.equal(parseScreenInput(null).ok, false);
  const long = parseScreenInput({ kind: "type", text: "a".repeat(SCREEN_TEXT_MAX * 2) });
  assert.ok(long.ok && long.input.kind === "type" && long.input.text.length === SCREEN_TEXT_MAX);
  const ctl = parseScreenInput({ kind: "type", text: "hi\x1b[31m\x07" });
  assert.ok(ctl.ok && ctl.input.kind === "type" && ctl.input.text === "hi[31m");
  const sc = parseScreenInput({ kind: "scroll", x: 1, y: 1, dy: -999 });
  assert.ok(sc.ok && sc.input.kind === "scroll" && sc.input.dy === -20);
});

check("typed text is an argument after --, never a shell string", () => {
  const calls = xdotoolCalls({ kind: "type", text: "$(reboot); --window x" });
  assert.deepEqual(calls, [
    ["type", "--clearmodifiers", "--delay", "8", "--", "$(reboot); --window x"],
  ]);
  assert.deepEqual(xdotoolCalls({ kind: "tap", x: 5, y: 6, button: "right" }), [
    ["mousemove", "--sync", "5", "6"],
    ["click", "3"],
  ]);
  assert.deepEqual(xdotoolCalls({ kind: "scroll", x: 1, y: 2, dy: -3 })[1], [
    "click",
    "--repeat",
    "3",
    "4",
  ]);
  const runner = src("desktop/src/main/computer-screen-share.ts");
  assert.match(runner, /execFile\(bin, args/);
  assert.doesNotMatch(runner, /\bexec\(|shell: true|execSync/);
});

check("a tap on the picture lands on the same spot of the real screen", () => {
  const f = { width: 1440, height: 900, screenWidth: 2880, screenHeight: 1800 };
  assert.deepEqual(frameToScreen({ x: 720, y: 450 }, f), { x: 1440, y: 900 });
  assert.deepEqual(frameToScreen({ x: 99999, y: -5 }, f), { x: 2879, y: 0 });
});

check("frames stay phone-sized", () => {
  assert.deepEqual(captureSize({ width: 3840, height: 2160 }), {
    width: SCREEN_MAX_SIDE,
    height: 810,
  });
  assert.deepEqual(captureSize({ width: 1280, height: 800 }), { width: 1280, height: 800 });
});

check(
  "consent is the computer's: only the tray writes it, the runner checks it before anything",
  () => {
    const runner = src("desktop/src/main/computer-screen-share.ts");
    assert.match(
      runner,
      /if \(!settings\.show\) return await sendOff\(base, token, 'not-shared'\)/,
    );
    assert.match(runner, /if \(!readScreenShareSettings\(\)\.control\)/);
    // viewing and control live in memory, never in a file sandboxed work can write
    assert.match(runner, /show: liveShow/);
    assert.match(runner, /control: liveShow && liveControl/);
    assert.doesNotMatch(runner, /screen-share\.json/);
    const tray = src("desktop/src/main/index.ts");
    assert.match(tray, /label: 'Show this screen in Loki'/);
    assert.match(tray, /writeScreenShareSettings/);
    // nothing reachable from the web writes the switches
    assert.doesNotMatch(src("desktop/src/main/poller.ts"), /writeScreenShareSettings/);
    const route = src("src/app/api/screen/input/route.ts");
    assert.match(route, /if \(!frame\.control && !row\.allowControlAway\)/);
    assert.match(route, /getPersonSessionUserId/);
    assert.match(route, /hostKeyHash/);
  },
);

check("the runner knows the three commands and re-checks the input itself", () => {
  for (const t of ["screen_start", "screen_stop", "screen_input"])
    assert.ok((FLEET_RUNNER_COMMAND_TYPES as readonly string[]).includes(t), t);
  assert.equal(validateCommand({ type: "screen_start", payload: { channel: "local" } }).ok, true);
  assert.equal(
    validateCommand({ type: "screen_input", payload: { input: { kind: "key", key: "Return" } } })
      .ok,
    true,
  );
  assert.equal(
    validateCommand({ type: "screen_input", payload: { input: { kind: "key", key: "F13" } } }).ok,
    false,
  );
});

check("the headless cloud builder never loads Electron for this", () => {
  const runner = src("desktop/src/main/computer-screen-share.ts");
  assert.doesNotMatch(runner, /^import .* from 'electron'/m);
  assert.match(runner, /await import\('electron'\)/);
  assert.match(src("desktop/src/main/poller.ts"), /await import\('\.\/computer-screen-share'\)/);
});

check("every reason the screen is off says what to do", () => {
  for (const w of Object.values(SCREEN_OFF_WORDS)) {
    assert.ok(w.title.length > 0 && w.line.length > 20);
  }
  const pane = src("src/components/screen/ComputerScreenPane.tsx");
  assert.match(pane, /NO_FRAME_MS/);
  assert.match(pane, /Update Loki on your computer/);
});

check("Wayland ydotool calls and per-machine screen routing work safely", () => {
  assert.deepEqual(ydotoolCalls({ kind: "type", text: "$(reboot)" }), [
    ["type", "--key-delay", "8", "--", "$(reboot)"],
  ]);
  assert.deepEqual(ydotoolCalls({ kind: "tap", x: 10, y: 20, button: "right" }), [
    ["mousemove", "--absolute", "-x", "10", "-y", "20"],
    ["click", "0xC1"],
  ]);
  assert.equal(screenChannel("u1"), "computer-screen:u1");
  assert.equal(screenChannel("u1", "laptop-2"), "computer-screen:u1:laptop-2");
});

console.log(`computer-screen: ${n} checks passed`);
