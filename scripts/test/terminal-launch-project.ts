/**
 * Which project the Terminal's empty state offers to start an agent in.
 *
 * The page context wins, even when that project already has a session: New
 * session then offers Open it / Start another on the same screen.
 *
 * Run: npx tsx scripts/test/terminal-launch-project.ts
 */
import { preferredLaunchProject } from "@/components/terminal/TerminalLaunch";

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

const P = (name: string) => ({ name, dir: `/home/g/dev/${name}`, agentPref: null });
const PROJECTS = [P("Bitbaum"), P("loki"), P("orangecat")];

console.log("terminal-launch-project:");

check("the project in scope wins over the first in the list", () => {
  assert(
    preferredLaunchProject(PROJECTS, "loki") === "loki",
    `expected loki, got ${preferredLaunchProject(PROJECTS, "loki")}`,
  );
});

check("with no project in scope it falls back to the first", () => {
  assert(preferredLaunchProject(PROJECTS, null) === "Bitbaum", "null should fall back");
  assert(preferredLaunchProject(PROJECTS, undefined) === "Bitbaum", "undefined should fall back");
  assert(preferredLaunchProject(PROJECTS, "") === "Bitbaum", "empty string should fall back");
});

check("a scoped project that cannot be launched does not get pre-selected", () => {
  assert(preferredLaunchProject(PROJECTS, "solon") === "Bitbaum", "unlaunchable must not win");
});

check("no projects at all yields no selection rather than throwing", () => {
  assert(preferredLaunchProject([], "loki") === "", "empty list");
});

check("the rule is stable across the render where scope arrives", () => {
  const first = preferredLaunchProject(PROJECTS, null);
  const afterHydration = preferredLaunchProject(PROJECTS, "loki");
  assert(first === "Bitbaum", "pre-hydration falls back");
  assert(afterHydration === "loki", "post-hydration follows the scope");
});

check("the project in scope stays selected when it already has a session", () => {
  assert(
    preferredLaunchProject(PROJECTS, "loki", ["loki"]) === "loki",
    "page context must win; Open it / Start another is the inline choice",
  );
});

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
