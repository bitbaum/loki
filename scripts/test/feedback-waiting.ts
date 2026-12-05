/**
 * Which reports wait for a human, fresh first, stale apart (lib/feedback/waiting.ts).
 * Run: npx tsx scripts/test/feedback-waiting.ts
 */
import { ageWords, freshFirst, isStale, isWaitingSource, STALE_DAYS } from "@/lib/feedback/waiting";

let failures = 0;
function check(name: string, cond: boolean) {
  if (cond) console.log(`  ✓ ${name}`);
  else {
    failures += 1;
    console.log(`  ✗ ${name}`);
  }
}
console.log("feedback-waiting:");
const NOW = Date.UTC(2026, 11, 4, 12, 0);
const ago = (ms: number) => new Date(NOW - ms);
const H = 3600_000;
const D = 24 * H;

check(
  "a visitor, a client and a seat wait for a person",
  ["visitor", "client", "member", null].every(isWaitingSource),
);
check(
  "AI review, the synthesizer and agents do not",
  ["ai_review", "synthesizer", "agent", "owner"].every((s) => !isWaitingSource(s)),
);
check(
  `a report is stale after ${STALE_DAYS} days, not before`,
  !isStale(ago(13 * D), NOW) && isStale(ago(15 * D), NOW),
);
const sorted = freshFirst([
  { createdAt: ago(3 * D) },
  { createdAt: ago(5 * 60_000) },
  { createdAt: ago(H) },
]);
check(
  "fresh first: the client who wrote five minutes ago is on top",
  +sorted[0].createdAt === NOW - 5 * 60_000,
);
check(
  "age in words",
  ageWords(ago(30_000), NOW) === "just now" &&
    ageWords(ago(14 * 60_000), NOW) === "14 min ago" &&
    ageWords(ago(3 * H), NOW) === "3 h ago" &&
    ageWords(ago(5 * D), NOW) === "5 d ago",
);

if (failures) {
  console.log(`\n  ${failures} failure(s)`);
  process.exit(1);
}
