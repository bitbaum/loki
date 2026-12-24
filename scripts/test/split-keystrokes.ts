// Keys typed in the terminal reach the session one write each
// (lib/session-keystrokes, splitKeystrokes). The report behind it: "the left
// arrow does not work" (10 Dec 2026). Pure.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  PASTE_END,
  PASTE_START,
  keystrokeWrites,
  pasteAsBlock,
  splitKeystrokes,
} from "../../src/lib/session-keystrokes";

const LEFT = "\x1b[D";
// Three presses of the left arrow that left the browser together are three keys.
assert.deepEqual(splitKeystrokes(LEFT + LEFT + LEFT), [LEFT, LEFT, LEFT]);
// "y" and Enter typed quickly: the Enter is its own write, so it submits.
assert.deepEqual(splitKeystrokes("y\r"), ["y", "\r"]);
// Ordinary typing stays one write; so does one key.
assert.deepEqual(splitKeystrokes("hello world"), ["hello world"]);
assert.deepEqual(splitKeystrokes(LEFT), [LEFT]);
assert.deepEqual(splitKeystrokes(""), []);
// Text, an arrow, more text, Backspace, Tab, Ctrl-C.
assert.deepEqual(splitKeystrokes(`ab${LEFT}c\x7f\t\x03`), ["ab", LEFT, "c", "\x7f", "\t", "\x03"]);
// Arrows in application mode, with modifiers, a function key, Home, Delete.
assert.deepEqual(splitKeystrokes("\x1bOD\x1b[1;5D\x1b[15~\x1b[H\x1b[3~"), [
  "\x1bOD",
  "\x1b[1;5D",
  "\x1b[15~",
  "\x1b[H",
  "\x1b[3~",
]);
// Alt and a letter is ESC and that letter; Escape alone is one key.
assert.deepEqual(splitKeystrokes("\x1bb\x1bf"), ["\x1bb", "\x1bf"]);
assert.deepEqual(splitKeystrokes("\x1b"), ["\x1b"]);
assert.deepEqual(splitKeystrokes("a\x1b"), ["a", "\x1b"]);
// Mouse reports: the numbered form and the old three-byte form.
assert.deepEqual(splitKeystrokes("\x1b[<0;10;5M\x1b[<0;10;5m"), ["\x1b[<0;10;5M", "\x1b[<0;10;5m"]);
assert.deepEqual(splitKeystrokes("\x1b[M !!x"), ["\x1b[M !!", "x"]);
// Lines pasted into a tool that was already running are one block (R38);
// a key, a word and what xterm marked itself are left alone.
assert.deepEqual(splitKeystrokes(pasteAsBlock("one\rtwo\rthree")), [
  `${PASTE_START}one\rtwo\rthree${PASTE_END}`,
]);
for (const same of ["\r", "\n", "a", "hello", LEFT, `${PASTE_START}a\rb${PASTE_END}`]) {
  assert.equal(pasteAsBlock(same), same);
}
// A paste is one write however long, with its newlines and escapes inside.
const paste = `${PASTE_START}line one\nline two ${LEFT} \r${PASTE_END}`;
assert.deepEqual(splitKeystrokes(`a${paste}\r`), ["a", paste, "\r"]);
// A paste whose end has not arrived yet is not cut into keys.
assert.deepEqual(splitKeystrokes(`${PASTE_START}half\nof it`), [`${PASTE_START}half\nof it`]);
// Letters outside ASCII are ordinary characters.
assert.deepEqual(splitKeystrokes("Zürich 東京\r"), ["Zürich 東京", "\r"]);
// Nothing is lost or reordered, whatever comes in.
for (const sample of [`x${LEFT}y\r\x1bOAz`, "\x1b[200~\x1b[201~", "\x1b]11;?\x07k", "\x1b\x1b[D"]) {
  assert.equal(splitKeystrokes(sample).join(""), sample);
}

// ── Every write fits the route (PRD 6.5.1 point 3) ──────────────────────────
// A paste of 10,000 characters typed straight into the terminal: it went out
// as one write over the route's 4,000 and was refused whole.
const ROUTE_MAX = 4000;
const long = PASTE_START + "é東".repeat(5000) + "\n" + "x".repeat(3000) + PASTE_END;
const writes = keystrokeWrites(long);
assert.ok(writes.length > 1);
assert.ok(
  writes.every((w) => w.length <= ROUTE_MAX),
  "no write is over the route's limit",
);
assert.equal(writes.join(""), long, "and nothing is lost or reordered");
// Never cut inside a character (a pair of code units).
const pairs = "😀".repeat(4000);
for (const w of keystrokeWrites(pairs))
  assert.equal(w.length % 2, 0, "a write does not end inside a character");
// Ordinary typing is unchanged: a key is still a write of its own.
assert.deepEqual(keystrokeWrites(`ab${LEFT}\r`), ["ab", LEFT, "\r"]);
// The route's limit is the one the pieces are cut for.
assert.match(fs.readFileSync("src/app/api/control/tab-inject-raw/route.ts", "utf8"), /max\(4000\)/);
// The terminal sends through it, and pastes through the terminal's own paste.
const view = fs.readFileSync("src/components/terminal/TerminalView.tsx", "utf8");
assert.match(
  view,
  /for \(const write of keystrokeWrites\(data\)\) await transport\.sendKey\(write\);/,
);
assert.match(view, /if \(t\) term\.paste\(t\);/);
console.log("split-keystrokes: ok");
