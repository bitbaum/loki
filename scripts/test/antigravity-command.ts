/**
 * Antigravity is started by its own command, `agy`, and by the older `gemini`
 * where only that is installed. Their options differ (R904).
 *
 * Run: npx tsx scripts/test/antigravity-command.ts
 */
import assert from "node:assert/strict";
import { agyCommand, findAntigravity } from "@/lib/agents/gemini";
import { PROVIDERS } from "@/lib/agents/provider-specs";

const at = (have: string[]) => (c: string) => (have.includes(c) ? `/bin/${c}` : null);
assert.equal(findAntigravity(at(["gemini", "agy"]))?.command, "agy");
assert.equal(findAntigravity(at(["gemini"]))?.command, "gemini");
assert.equal(findAntigravity(at([])), null);
assert.equal(agyCommand(undefined, "ask"), "agy");
assert.equal(agyCommand(undefined, "auto"), "agy --mode accept-edits");
assert.match(agyCommand("gemini-3-pro", "full"), /^agy --dangerously-skip-permissions --model /);
const probe = PROVIDERS.find((p) => p.id === "gemini")!.probe!;
assert.equal(probe("/usr/bin/agy")[0], "-p");
assert.equal(probe("/usr/bin/gemini")[0], "--skip-trust");
assert.equal(probe("/home/agy/bin/gemini")[0], "--skip-trust");
console.log("antigravity-command: ok");
