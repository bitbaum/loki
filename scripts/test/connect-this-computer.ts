/**
 * Inside Loki Desktop, Terminal and Compute offer Connect this computer,
 * and never Get Loki Desktop.
 * Run: npx tsx scripts/test/connect-this-computer.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path: string) => readFileSync(path, "utf8");
const connect = read("src/components/desktop/ConnectThisComputer.tsx");
const terminal = read("src/components/terminal/TerminalOfflineActions.tsx");
const empty = read("src/components/terminal/TerminalEmpty.tsx");
const compute = read("src/components/redesign/compute/ComputePage.tsx");
const tray = read("desktop/src/main/index.ts");
const copy = read("src/config/machines.ts");

assert.match(copy, /connect: "Connect this computer"/);
assert.match(connect, /connectInBrowser/);
assert.match(connect, /machinePaired/);
assert.match(terminal, /ConnectThisComputer/);
assert.match(terminal, /useHideDesktopDownload/);
assert.match(empty, /connectWhy/);
assert.match(compute, /ConnectThisComputer/);
assert.match(compute, /insideDesktop \?/);
assert.match(tray, /Connect this computer/);
assert.doesNotMatch(connect, /Get Loki Desktop/);

console.log("connect-this-computer: ok");
