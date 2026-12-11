// How big today's context packets are (lib/context-packet/sizes; redesign PRD
// R21, first step). Pure.
import assert from "node:assert/strict";
import { packetSizes, packetSizesReport } from "../../src/lib/context-packet/sizes";

const measured = packetSizes([
  ...Array.from({ length: 9 }, (_, i) => ({ kind: "custom", characters: 400 * (i + 1) })),
  { kind: "custom", characters: 40_000 },
  { kind: "next_best", characters: 12_000 },
  { kind: "next_best", characters: 16_000 },
  { kind: "custom", characters: 0 }, // nothing was sent: not a size of zero
  { kind: "custom", characters: Number.NaN },
]);
assert.deepEqual(measured.rows, [
  { kind: "custom", count: 10, p50: 500, p90: 900, max: 10_000 },
  { kind: "next_best", count: 2, p50: 3000, p90: 4000, max: 4000 },
]);
assert.deepEqual(measured.all, { kind: "all kinds", count: 12, p50: 600, p90: 4000, max: 10_000 });

const report = packetSizesReport(measured, { days: 30 });
assert.match(report, /^Prompts sent in the last 30 days, in estimated tokens/);
assert.match(report, /an estimate/);
assert.match(report, /\| custom \| 10 \| 500 \| 900 \| 10000 \|/);
assert.match(report, /\| all kinds \| 12 \| 600 \| 4000 \| 10000 \|/);
// Nothing sent: said, not a table of zeros.
assert.equal(
  packetSizesReport(packetSizes([]), { days: 7 }),
  "No prompt was sent in the last 7 days, so there is nothing to measure.",
);
console.log("context-packet-sizes: ok");
