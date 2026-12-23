/**
 * The Browser view with no page on it says one plain sentence and offers at
 * most one button (G, 6 Dec 2026: "ok, so no way to use browser"). Pinned:
 * every state has its sentence and its one way on; a refusal is said before
 * anyone types; Playwright's own words never reach the screen.
 *
 * Pure: no browser, no DOM.
 */
import assert from "node:assert/strict";
import {
  BROWSER_CLOSED_WORDS,
  browserNextStep,
  browserUnavailableFrame,
  paneResize,
  plainBrowserError,
  type BrowserClosedReason,
} from "../../src/lib/bot-browser-live-rules";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n += 1;
  console.log(`  ✓ ${name}`);
};

const reasons = Object.keys(BROWSER_CLOSED_WORDS) as BrowserClosedReason[];

check("every state is one or two short sentences, with no operator words", () => {
  for (const r of reasons) {
    const w = BROWSER_CLOSED_WORDS[r];
    assert.ok(w.length > 10 && w.length <= 110, `${r}: ${w}`);
    assert.doesNotMatch(w, /builder|runner|chromium|playwright|cdp|error|failed/i, r);
  }
});

check("the empty state says how to open a page, and points nowhere it is not", () => {
  const w = BROWSER_CLOSED_WORDS.none;
  assert.match(w, /Type an address/);
  assert.match(w, /Open/);
  // The agent box is below on a phone and to the left on a wide screen.
  assert.doesNotMatch(w, /below|ask an agent/i);
});

check("the page is laid out for its pane, and only when it does not fit", () => {
  const page = { width: 1280, height: 800, sharp: false };
  assert.deepEqual(paneResize({ width: 388, height: 512.4, density: 3 }, page), {
    width: 388,
    height: 512,
    sharp: true,
  });
  // A scrollbar or a rounding is not a resize, and neither is a hidden pane.
  assert.equal(paneResize({ width: 1278, height: 803, density: 1 }, page), null);
  assert.equal(paneResize({ width: 0, height: 0, density: 2 }, page), null);
  // Past the bounds the page keeps to them, and asks once, not forever.
  const huge = paneResize({ width: 5120, height: 2000, density: 1 }, page)!;
  assert.deepEqual([huge.width, huge.height], [2560, 1600]);
  assert.equal(paneResize({ width: 5120, height: 2000, density: 1 }, huge), null);
});

check("typing is the way in when nothing is wrong: no extra button", () => {
  assert.equal(browserNextStep("none"), null);
});

check("every other state has exactly one way on", () => {
  for (const r of reasons.filter((x) => x !== "none")) {
    const step = browserNextStep(r);
    assert.ok(step && step.label.length > 0, r);
  }
  assert.deepEqual(browserNextStep("private"), { label: "Ask for access", kind: "ask-access" });
  assert.equal(browserNextStep("failed")?.label, "Try again");
  assert.equal(browserNextStep("idle")?.label, "Open it again");
});

check("a refusal is said before anyone types an address", () => {
  assert.deepEqual(browserUnavailableFrame({ allowed: false }), {
    state: "closed",
    reason: "private",
  });
  assert.deepEqual(browserUnavailableFrame({ allowed: true, installed: false }), {
    state: "closed",
    reason: "unavailable",
  });
  assert.equal(browserUnavailableFrame({ allowed: true, installed: true }), null);
  assert.equal(browserUnavailableFrame({ allowed: true }), null);
});

check("Playwright's words become a sentence a person can act on", () => {
  const cases: [string, RegExp][] = [
    [
      "page.goto: net::ERR_NAME_NOT_RESOLVED at https://no-such-place.invalid/\nCall log:\n  - navigating",
      /not found/,
    ],
    ["page.goto: net::ERR_CONNECTION_REFUSED at https://x.test/", /did not answer/],
    ["page.goto: Timeout 30000ms exceeded.\nCall log:", /too long/],
    ["page.goto: net::ERR_CERT_DATE_INVALID at https://x.test/", /certificate/],
    ["page.goto: net::ERR_FAILED at https://10.0.0.1/", /cannot be opened from here/],
    ["page.mouse.click: Target page, context or browser has been closed", /closed/],
  ];
  for (const [raw, want] of cases) {
    const out = plainBrowserError(raw);
    assert.match(out, want, raw);
    assert.doesNotMatch(out, /net::|page\.|Call log|https?:/, out);
  }
});

check("a sentence that is already plain passes through", () => {
  assert.equal(plainBrowserError("That is not a web address."), "That is not a web address.");
  assert.ok(plainBrowserError("x".repeat(500)).length <= 160);
});

console.log(`browser-panel-words: ${n} passed`);
