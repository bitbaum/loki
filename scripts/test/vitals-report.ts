/**
 * The speed report of the signed-in screens (R22): a miss is marked, what could
 * not be measured is said, and a screen that failed is not reported as fast.
 *
 *   npx tsx scripts/test/vitals-report.ts
 */
import assert from "node:assert/strict";
import { median, percentile, vitalsReport } from "../shots/vitals-report";

assert.equal(median([3, 1, 2]), 2);
assert.equal(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95), 10);
assert.equal(percentile([1, 2, 3, 4], 50), 2);
assert.equal(percentile([], 95), 0);

const report = vitalsReport({
  pages: [
    { name: "Inbox", lcp: 1800, cls: 0, tap: 40, js: 150 * 1024 },
    { name: "Terminal", lcp: 3100, cls: 0.2, tap: null, js: 500 * 1024 },
  ],
  endpoints: [{ path: "/api/v1/inbox", status: 200, ms: [10, 20, 900] }],
  failed: ["Loki: it did not open"],
  at: new Date("2026-12-24T10:00:00Z"),
  visits: 3,
});
assert.match(report, /\| Inbox \| 1\.80 s \| 0\.000 \| 40 ms \| 150 kB \|/);
assert.match(
  report,
  /\| Terminal \| \*\*3\.10 s\*\* \| \*\*0\.200\*\* \| not timed \| \*\*500 kB\*\* \|/,
);
assert.match(report, /\| \/api\/v1\/inbox \| 200 \| 20 ms \| \*\*900 ms\*\* \|/);
assert.match(report, /Not measured: Loki: it did not open/);
assert.match(report, /need a connected machine/);
console.log("vitals-report: ok");
