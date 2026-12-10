import fs from "node:fs";
import { parsePrd } from "@/lib/prd/parse";
const prd = parsePrd(fs.readFileSync("docs/prd/loki-redesign/LOKI-REDESIGN-PRD.md", "utf8"));
const want = process.argv.slice(2);
for (const i of prd.items) {
  if (want.length && !want.includes(i.id)) continue;
  console.log(`\n=== ${i.id} [phase ${i.phase}] ${i.title}\n  needs: ${i.sections.join(", ")} | mockups: ${i.mockups} | tests: ${i.tests} | stop: ${i.stop}\n${i.body ?? "(no body)"}`);
}
