/** The Links bar lists work links only (R44). Run: npx tsx scripts/test/terminal-links.ts */
import assert from "node:assert/strict";
import { isWorkLink } from "@/lib/terminal-links";

for (const url of [
  "https://github.com/bitbaum/loki/pull/1902",
  "https://git.orangecat.ch/bitbaum/loki",
  "http://localhost:3000/inbox",
  "https://demo.orangecat.ch/",
])
  assert.ok(isWorkLink(url), url);
for (const url of [
  "https://docs.anthropic.com/en/docs/claude-code",
  "https://github.com/bitbaum/loki",
  "https://nextjs.org/docs",
  "not a url",
])
  assert.ok(!isWorkLink(url), url);
console.log("terminal-links: ok");
