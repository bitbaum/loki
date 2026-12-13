// Keys typed in the terminal reach the session one write each
// (lib/session-keystrokes, splitKeystrokes). The report behind it: "the left
// arrow does not work" (10 Dec 2026). Pure.
import assert from "node:assert/strict";
import { PASTE_END, PASTE_START, splitKeystrokes } from "../../src/lib/session-keystrokes";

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
console.log("split-keystrokes: ok");
