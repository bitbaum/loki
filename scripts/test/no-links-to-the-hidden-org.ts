// A public page does not send a visitor to the bitbaum organisation on
// GitHub. GitHub hides it from anyone not signed in to it: every such link
// answered 404 to a visitor (checked 11 Dec 2026: the issues page, a pull
// request, the LICENSE file, the releases, the organisation itself). The
// footer's "GitHub issues", the Support card, Privacy's contact, the
// quickstart and each pull request number in the changelog all led there.
//
// Reads source. Two pages are left for the owner to decide, because what they
// say is about the licence and the code being open, not about a link: the
// License page, and "Build the desktop app from source" on Download.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const WAITS_FOR_THE_OWNER = new Set([
  "src/app/license/page.tsx",
  "src/config/marketing-content.ts",
]);
// What a signed-in member of the organisation sees is not a public page.
const NOT_PUBLIC = ["src/app/(app)/", "src/app/api/"];

function files(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files(full, out);
    else if (/\.(tsx|ts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const found: string[] = [];
for (const file of [
  ...files("src/app"),
  ...files("src/components/public"),
  "src/config/marketing-content.ts",
]) {
  if (NOT_PUBLIC.some((p) => file.startsWith(p)) || WAITS_FOR_THE_OWNER.has(file)) continue;
  const lines = fs.readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const code = line.trim();
    if (code.startsWith("//") || code.startsWith("*") || code.startsWith("/*")) return;
    if (/github\.com\/bitbaum(?![\w-])|github\.com\/bitbaum\//.test(code))
      found.push(`${file}:${i + 1}`);
  });
}
assert.deepEqual(found, [], `a public page links to the hidden organisation: ${found.join(", ")}`);
// The two that wait are still there to be decided, not forgotten.
for (const file of WAITS_FOR_THE_OWNER)
  assert.match(fs.readFileSync(file, "utf8"), /github\.com\/bitbaum/, `${file} still waits`);
console.log("no-links-to-the-hidden-org: ok");
