/**
 * Honeypot, timing, empty and link-only text (lib/feedback/spam-guard.ts).
 * Run: npx tsx scripts/test/feedback-spam-guard.ts
 */
import { judgeIngest, MIN_FILL_MS, spamReason } from "@/lib/feedback/spam-guard";

let failures = 0;
function check(name: string, cond: boolean) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.log(`  ✗ ${name}`);
  }
}
console.log("feedback-spam-guard:");
const v = (o: Parameters<typeof judgeIngest>[0]) => judgeIngest(o).kind;
check("a real note passes", v({ text: "Make the button blue", elapsedMs: 9000 }) === "ok");
check(
  "a note from an older widget (no timing) passes",
  v({ text: "Make the button blue" }) === "ok",
);
check(
  "a filled honeypot is spam",
  judgeIngest({ text: "hi there", honeypot: "http://x" }).kind === "spam",
);
check(
  "a form sent in under 1.5 s is spam",
  judgeIngest({ text: "buy now please", elapsedMs: MIN_FILL_MS - 1 }).kind === "spam",
);
check("1.5 s exactly is a person", v({ text: "ok then", elapsedMs: MIN_FILL_MS }) === "ok");
check("empty is refused", v({ text: "   " }) === "refuse");
check(
  "a link and nothing else is refused",
  v({ text: "https://spam.example/x?y=1" }) === "refuse" &&
    v({ text: "www.a.com !!!" }) === "refuse",
);
check(
  "a link with a request is a request",
  v({ text: "please fix https://a.com/pricing, the price is wrong", elapsedMs: 5000 }) === "ok",
);
check(
  "a spam row is filed under a code, not a sentence",
  spamReason("honeypot") === "spam:honeypot",
);

if (failures) {
  console.log(`\n  ${failures} failure(s)`);
  process.exit(1);
}
