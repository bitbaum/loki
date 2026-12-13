// What a terminal window is given from a machine's stream (G, 11 Dec 2026:
// the view garbled, and opening the session elsewhere reset it).
//  1. Nothing is rewritten: every frame is the PTY's own bytes.
//  2. A window that is live does not take the screen re-sent for another
//     window that opened.
import assert from "node:assert/strict";
import fs from "node:fs";
import { takesFrame } from "../../src/lib/sse-bus";

const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

// ── 1. No line-end conversion, on either screen ─────────────────────────────
const transport = strip(fs.readFileSync("src/components/terminal/terminal-transport.ts", "utf8"));
assert.doesNotMatch(transport, /convertEol: true/);
assert.match(transport, /h\.onOutput\(frame\);/, "a frame reaches the terminal as it came");
for (const file of [
  "src/components/terminal/TerminalView.tsx",
  "src/components/terminal/use-live-mode.ts",
])
  assert.match(
    fs.readFileSync(file, "utf8"),
    /convertEol: transport\.convertEol/,
    `${file} takes the transport's word`,
  );
// The one line the machine writes itself brings its own carriage returns.
const streamer = fs.readFileSync("desktop/src/main/peek-streamer.ts", "utf8");
assert.match(streamer, /`\\r\\n\\x1b\[2m\[no live agent in/);

// ── 2. Who takes a frame ────────────────────────────────────────────────────
// Live bytes and a stream's first screen are for every window.
assert.equal(takesFrame({}, { live: true }), true);
assert.equal(takesFrame({}, { live: false }), true);
// The screen re-sent because another window opened: only for a window that is
// not live yet. A live one would lose its screen and its scrollback to it.
assert.equal(takesFrame({ join: true }, { live: false }), true);
assert.equal(takesFrame({ join: true }, { live: true }), false);

// The machine does not restart a running stream for a new window...
const code = strip(streamer);
assert.match(
  code,
  /if \(running\?\.live\) \{[\s\S]*?postFrame\(base, token, tab, 0, snapshot\.slice\(-MAX_FRAME\), false, true\)[\s\S]*?return/,
);
const poller = strip(fs.readFileSync("desktop/src/main/poller.ts", "utf8"));
assert.doesNotMatch(
  poller,
  /case 'peek_start': \{\s*stopPeek/,
  "a new window does not stop the stream the others are reading",
);
// ...the route passes the mark on, and each window decides for itself.
assert.match(
  fs.readFileSync("src/app/api/control/peek-frame/route.ts", "utf8"),
  /join: z\.boolean\(\)\.optional\(\)/,
);
const route = strip(fs.readFileSync("src/app/api/control/peek-stream/route.ts", "utf8"));
assert.match(
  route,
  /const viewer = \{ live: false \};[\s\S]*?if \(!takesFrame\(payload, viewer\)\) return;\s*viewer\.live = true;/,
);
// The remembered screen sent on opening does not make a window live: the
// machine's own screen must still replace it.
assert.ok(route.indexOf("cached: true") < route.indexOf("const viewer = { live: false }"));

// ── 3. The last row is not hidden behind a scrollbar ────────────────────────
const css = fs.readFileSync("src/app/globals.css", "utf8");
assert.match(css, /\.ui-term-host \{[^}]*overflow-x-auto[^}]*scrollbar-width: none;[^}]*\}/);
assert.match(css, /\.ui-term-host::-webkit-scrollbar \{\s*display: none;/);
console.log("terminal-frames: ok");
