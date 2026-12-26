/**
 * A tool call as one human line in the conversation view (lib/tool-line).
 * Run: npx tsx scripts/test/tool-line.ts
 */
import assert from "node:assert/strict";
import { humanToolLine } from "@/lib/tool-line";

const bash = (summary: string, status: "done" | "running" = "done") => ({
  name: "Bash",
  summary,
  status,
});
const cases: Array<[Parameters<typeof humanToolLine>[0], string]> = [
  // The owner's screenshot, 6 Dec 2026.
  [bash("cd ~/dev/loki; v=$(node -p \"require('./package.json').version\")"), "Ran node"],
  [bash("cd /home/user/loki && git status"), "Checked git"],
  [bash("git push -u origin HEAD", "running"), "Pushing the branch"],
  [bash("npx tsc --noEmit"), "Checked types"],
  [bash("NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/test/tool-line.ts"), "Ran tests"],
  [bash("pnpm install"), "Installed packages"],
  [bash("sleep 20"), "Waited"],
  [bash("for f in failed passed; do rg $f log; done", "running"), "Searching the code"],
  [bash("for f in a b; do convert $f; done", "running"), "Running convert"],
  [bash(""), "Ran a command"],
  [{ name: "Edit", summary: "src/components/Header.tsx", status: "done" }, "Edited Header.tsx"],
  [{ name: "Read", summary: "/a/b/README.md", status: "running" }, "Reading README.md"],
  [{ name: "Grep", summary: "foo", status: "done" }, "Searched the code"],
  [{ name: "Mystery", summary: "x", status: "done" }, "Used Mystery"],
];
for (const [tool, want] of cases) {
  assert.equal(humanToolLine(tool as never), want, `${tool.name} ${tool.summary}`);
  console.log(`  ✓ ${want}`);
}
// Never the raw command on the line.
assert.ok(!humanToolLine(bash("cd ~/dev/loki; v=$(node -p 1)") as never).includes("cd "));
console.log("\ntool-line: all passed");
