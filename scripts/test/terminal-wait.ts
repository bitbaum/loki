/**
 * Every Terminal wait ends (lib/terminal-wait): slow after a few seconds,
 * over after twenty, and the end names who is not answering with a way on.
 * Owner's phone, 2026-12-07: "Opening the terminal…" spun with no end.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  terminalWaitPhase,
  terminalWaitView,
  WAIT_GIVE_UP_MS,
  WAIT_OPEN_UNLISTED_MS,
  WAIT_SLOW_MS,
} from "../../src/lib/terminal-wait";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};
const none = (elapsedMs: number) => terminalWaitPhase({ elapsedMs, answer: "none", listed: false });

check("a wait is normal, then slow, then over", () => {
  assert.equal(none(0), "opening");
  assert.equal(none(WAIT_SLOW_MS - 1), "opening");
  assert.equal(none(WAIT_SLOW_MS), "slow");
  assert.equal(none(WAIT_GIVE_UP_MS - 1), "slow");
  assert.equal(none(WAIT_GIVE_UP_MS), "no-answer");
  assert.ok(WAIT_SLOW_MS < WAIT_GIVE_UP_MS && WAIT_GIVE_UP_MS <= 30_000);
});

check("'open' with no screen ends too, instead of waiting for a tab forever", () => {
  const open = (openForMs: number, listed: boolean) =>
    terminalWaitPhase({ elapsedMs: 60_000, answer: "open", openForMs, listed });
  assert.equal(open(0, false), "opening");
  assert.equal(open(WAIT_OPEN_UNLISTED_MS, false), "no-screen");
  assert.equal(open(WAIT_OPEN_UNLISTED_MS * 10, true), "opening");
});

check("an error is an end of its own", () => {
  assert.equal(terminalWaitPhase({ elapsedMs: 0, answer: "failed", listed: false }), "error");
});

check("every ended phase has a way on, and Try again is always among them", () => {
  for (const phase of ["no-answer", "no-screen", "error"] as const)
    for (const channel of ["local", "cloud"] as const)
      for (const cloud of [true, false]) {
        const v = terminalWaitView(phase, channel, cloud, "x");
        assert.equal(v.ended, true);
        assert.ok(v.actions.includes("retry"), `${phase}/${channel}/${cloud}`);
        assert.ok(v.actions.includes("sessions"));
      }
});

check("the cloud is offered first, and only to someone waiting on their computer", () => {
  assert.equal(terminalWaitView("no-answer", "local", true).actions[0], "cloud");
  assert.ok(!terminalWaitView("no-answer", "local", false).actions.includes("cloud"));
  assert.ok(!terminalWaitView("no-answer", "cloud", true).actions.includes("cloud"));
  assert.ok(terminalWaitView("slow", "local", true).actions.includes("cloud"));
});

check("it names who is not answering, in plain words", () => {
  assert.equal(
    terminalWaitView("no-answer", "local", false).title,
    "The computer with Loki Desktop isn't answering",
  );
  assert.equal(
    terminalWaitView("no-answer", "cloud", false).title,
    "Loki Cloud isn't answering",
  );
  assert.equal(terminalWaitView("opening", "local", true).ended, false);
});

check("no request in the wait can hang, and the pane has its own deadline", () => {
  const hook = readFileSync("src/components/terminal/use-home-terminal.ts", "utf8");
  assert.match(hook, /AbortSignal\.timeout\(WAIT_REQUEST_TIMEOUT_MS\)/);
  const view = readFileSync("src/components/terminal/TerminalView.tsx", "utf8");
  assert.match(view, /NO_CONNECT_MS/);
  assert.match(view, /setTimeout\(\(\) => setStalled\(true\), NO_CONNECT_MS\)/);
});

console.log(`terminal-wait: ${n} checks passed`);
