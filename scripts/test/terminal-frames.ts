// What the terminal is given from a machine's stream (components/terminal/
// terminal-transport; G, 11 Dec 2026: the view garbled). Live PTY bytes are
// never rewritten; a snapshot of text gets its line ends.
import assert from "node:assert/strict";
import fs from "node:fs";
import { frameForTerminal } from "../../src/components/terminal/terminal-transport";

// Live bytes: a bare line feed moves down and keeps the column. Untouched.
const live = "\x1b[5;10Habc\ndef\x1b[2K\r\nxyz";
assert.equal(frameForTerminal(live, true), live);
// A snapshot: lines of text. Each starts at the left edge.
assert.equal(frameForTerminal("one\ntwo\nthree", false), "one\r\ntwo\r\nthree");
// One that already has its carriage returns is not given a second.
assert.equal(frameForTerminal("one\r\ntwo\nthree", false), "one\r\ntwo\r\nthree");
assert.equal(frameForTerminal("", false), "");

// The terminal itself converts nothing for this stream, on either screen.
const transport = fs.readFileSync("src/components/terminal/terminal-transport.ts", "utf8");
assert.doesNotMatch(transport.replace(/\/\*[\s\S]*?\*\//g, ""), /convertEol: true/);
assert.match(transport, /h\.onOutput\(frameForTerminal\(frame, append === true\)\)/);
console.log("terminal-frames: ok");
