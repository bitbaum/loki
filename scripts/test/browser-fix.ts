/** "Fix this" from the browser panel: the message the session receives. */
import assert from "node:assert/strict";
import { FIX_WHAT_MAX, fixRequest } from "@/lib/browser-fix";

const m = fixRequest(
  "https://demo.example/menu",
  "  The price list overlaps the photo on a phone ",
);
assert.match(
  m,
  /^On https:\/\/demo\.example\/menu — The price list overlaps the photo on a phone\n/,
);
assert.match(m, /fix this in this project/);
assert.match(m, /When the fix is live, tell me/);
assert.ok(fixRequest("https://x.test", "y".repeat(5000)).length < FIX_WHAT_MAX + 300, "capped");
console.log("✓ browser-fix: the page, what is wrong in the person's words, and what to do");
