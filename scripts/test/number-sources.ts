/**
 * Every number on Compute says where it comes from (R138.5): each fact of a
 * machine and each block of the page has its "Where does this come from?",
 * and no explanation is kept for a number that is not shown.
 *
 * Run: npx tsx scripts/test/number-sources.ts
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { NUMBER_SOURCES } from "@/config/number-sources";

const read = (name: string) =>
  fs.readFileSync(
    name === "ComputePage"
      ? "src/components/redesign/compute/ComputePage.tsx"
      : `src/components/machines/${name}.tsx`,
    "utf8",
  );

const card = read("MachineCardView");
const facts = [...card.matchAll(/<dt>([\s\S]*?)<\/dt>/g)].map((m) => m[1]!);
assert.ok(facts.length >= 10, "the machine's facts are found");
for (const fact of facts) assert.match(fact, /<WhereFrom /, `a fact without its source: ${fact}`);

/** Blocks that hold links and no figure of their own. */
const NO_NUMBER = ["What your projects run on"];
for (const name of ["ComputeNow", "CapacityNow", "ComputePage"]) {
  for (const m of read(name).matchAll(/<Section\s([\s\S]*?)>\n/g)) {
    const title = /title="([^"]+)"/.exec(m[1]!)?.[1] ?? "?";
    if (NO_NUMBER.includes(title)) continue;
    assert.match(m[1]!, /<WhereFrom /, `${name}: "${title}" does not say where it comes from`);
  }
}
for (const m of read("ComputePage").matchAll(/<h2[^>]*ui-mgroup-title[^>]*>([\s\S]*?)<\/h2>/g))
  assert.match(m[1]!, /<WhereFrom /, `a group without its source: ${m[1]}`);

const used = new Set(
  execFileSync("git", ["grep", "-hoE", "--untracked", 'WhereFrom of="[a-z-]+"', "--", "src"], {
    encoding: "utf8",
  })
    .trim()
    .split("\n")
    .map((l) => l.split('"')[1]!),
);
const plain = /\b(cgroup|PSI|heartbeat|probe|snapshot|payload|daemon)\b/i;
for (const [id, s] of Object.entries(NUMBER_SOURCES)) {
  assert.ok(used.has(id), `${id} explains a number no page shows`);
  assert.doesNotMatch(
    `${s.label} ${s.means} ${s.from} ${s.age ?? ""}`,
    plain,
    `${id}: plain words`,
  );
}
console.log(`number-sources: ok (${used.size} sources, ${facts.length} machine facts)`);
