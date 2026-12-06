/**
 * Which reports wait for a human, fresh first, stale apart (lib/feedback/waiting.ts).
 * Run: npx tsx scripts/test/feedback-waiting.ts
 */
import { readFileSync } from "node:fs";
import {
  ageWords,
  freshFirst,
  isInternalReport,
  isSelfDeclaredTest,
  isReportToRead,
  isStale,
  isWaitingSource,
  reportWords,
  STALE_DAYS,
  waitingCounts,
} from "@/lib/feedback/waiting";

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

// ── A report to read has words, and they are a person's (2026-12-05) ────────
const CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const visitor = { text: "The button does nothing on my phone", userAgent: CHROME };
check("a visitor's report with words is one to read", isReportToRead(visitor));
check(
  "an empty report, or one of only spaces, is not",
  ["", "   ", "\n\t", null, undefined].every((text) => !isReportToRead({ ...visitor, text })),
);
check(
  "the loop check's filings are not (either marker)",
  !isReportToRead({ ...visitor, text: "[e2e-probe] widget round trip" }) &&
    !isReportToRead({ ...visitor, text: "[loki-e2e] widget round trip" }),
);
const botBrowser = readFileSync("src/lib/bot-browser.ts", "utf8");
check(
  "Loki's bot browser still signs itself the way this rule reads it",
  /Loki bot browser"/.test(botBrowser),
);
check(
  "Loki's bot browser, a headless Chrome and a script are internal",
  [
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36 Loki bot browser",
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
    "node",
    "undici",
    "curl/8.5.0",
  ].every((userAgent) => isInternalReport({ ...visitor, userAgent })),
);
check(
  "a person's browser is not, and neither is a row with no user agent",
  !isInternalReport(visitor) && !isInternalReport({ text: visitor.text, userAgent: null }),
);
check(
  "the owner trying their own widget is internal; a signed-in client is not",
  isInternalReport({ ...visitor, reporterUserId: "owner", ownerUserId: "owner" }) &&
    !isInternalReport({ ...visitor, reporterUserId: "client", ownerUserId: "owner" }) &&
    !isInternalReport({ ...visitor, reporterUserId: null, ownerUserId: "owner" }),
);
const mixed = [
  { ...visitor, createdAt: ago(H) },
  { ...visitor, text: "  ", createdAt: ago(H) },
  { ...visitor, text: "[e2e-probe] hello", createdAt: ago(2 * H) },
  { ...visitor, userAgent: "node", createdAt: ago(2 * H) },
  { ...visitor, createdAt: ago(20 * D) },
  { ...visitor, text: "", createdAt: ago(20 * D) },
];
const counts = waitingCounts(mixed, NOW);
check(
  "the count is of reports to read only: one fresh, one stale, out of six rows",
  counts.fresh === 1 && counts.stale === 1,
);
check(
  "the list, filtered by the same rule, has exactly as many rows as the count",
  mixed.filter(isReportToRead).length === counts.fresh + counts.stale,
);
const queries = readFileSync("src/db/queries/site-feedback.ts", "utf8");
const fnBody = (name: string) => {
  const from = queries.indexOf(`export async function ${name}(`);
  return queries.slice(from, queries.indexOf("\n}\n", from));
};
check(
  "the count and the list read the same rows through the same rule",
  /waitingCandidates\(userId\)/.test(fnBody("listFeedbackSummary")) &&
    /waitingCounts\(/.test(fnBody("listFeedbackSummary")) &&
    /waitingCandidates\(userId\)\)\.filter\(isReportToRead\)/.test(fnBody("listWaitingReports")),
);
check(
  "the count is not a second filter written in SQL",
  !/count\(\*\) filter/.test(fnBody("listFeedbackSummary")),
);

// ── The row shows the visitor's words; Loki's reading is second ─────────────
const words = reportWords({
  text: " The button does nothing on my phone ",
  meaning: "The booking button is unresponsive on mobile.",
});
check(
  "the visitor's own words lead, the reading follows",
  words.text === "The button does nothing on my phone" &&
    words.reading === "The booking button is unresponsive on mobile.",
);
check(
  "a reading that only repeats the words is not shown twice",
  reportWords({ text: "Make the logo bigger", meaning: "make the  logo bigger" }).reading ===
    null &&
    reportWords({ text: "Make the logo bigger", meaning: null }).reading === null &&
    reportWords({ text: "Make the logo bigger", meaning: "  " }).reading === null,
);
// A tester's hand-written "it is a test, ignore it" is not a report to read.
check(
  "notes that say they are a test and ask to be ignored are left out",
  [
    "QA TEST — please ignore",
    "QA TEST from Andrew, please ignore this one",
    "QA test — ignore. No issue reported.",
    "qa-test: no issue reported",
    "This is just a test, please disregard",
    "TEST - ignore",
    "Testing only. Please ignore.",
  ].every((text) => isSelfDeclaredTest(text) && !isReportToRead({ ...visitor, text })),
);
check(
  "a person who mentions a test or asks to ignore something is still read",
  [
    "The test page is broken on my phone",
    "Please ignore my last note, the real problem is the checkout button",
    "Your speed test shows the wrong number",
    "I was testing the form and it lost my message",
    "Contest entry form does not submit — please fix",
  ].every((text) => !isSelfDeclaredTest(text) && isReportToRead({ ...visitor, text })),
);

const card = readFileSync("src/components/control/WaitingReports.tsx", "utf8");
check(
  "the Home row draws the words as their own block, from reportWords",
  /<blockquote className="ui-inbox-row-quote">\{words\.text\}<\/blockquote>/.test(card) &&
    /const words = reportWords\(r\)/.test(card),
);
check(
  "the row never shows the reading in place of the words, nor inline spans that run together",
  !/r\.meaning \?\?/.test(card) && !/<span className="ui-inbox-row-title">/.test(card),
);
check(
  "the quote has a style of its own",
  /\.ui-inbox-row-quote \{/.test(readFileSync("src/app/globals.css", "utf8")),
);

if (failures) {
  console.log(`\n  ${failures} failure(s)`);
  process.exit(1);
}
