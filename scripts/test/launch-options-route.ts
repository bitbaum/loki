/**
 * New session's data route exists, authenticates, and reads the machine report.
 * Run: npx tsx scripts/test/launch-options-route.ts
 */
import { readFileSync } from "fs";
import { join } from "path";

const ROOT = join(import.meta.dirname, "../..");
const route = readFileSync(join(ROOT, "src/app/api/terminal/launch-options/route.ts"), "utf8");
const loader = readFileSync(join(ROOT, "src/lib/agents/launch-machines-load.ts"), "utf8");
const dialog = readFileSync(join(ROOT, "src/components/terminal/TerminalLaunch.tsx"), "utf8");

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

console.log("launch-options-route:");

check("the route authenticates and reads snapshots", () => {
  assert(route.includes("getApiUserId"), "no auth");
  assert(route.includes("loadLaunchMachines"), "does not load the machines");
  assert(loader.includes("getRuntimeSnapshots"), "does not read machine reports");
  assert(loader.includes("providerInventory"), "does not read the AI-tool inventory");
  assert(loader.includes("readAiTools"), "does not read account tool switches");
});

check("the dialog loads that route and the check route from #1886", () => {
  assert(dialog.includes("/api/terminal/launch-options"), "dialog does not fetch launch options");
  assert(dialog.includes("/api/machines/ai-tools/check"), "dialog cannot Check again");
  assert(dialog.includes("/api/machines/ai-tools"), "dialog cannot Turn on");
});

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
