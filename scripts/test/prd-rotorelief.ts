// The rotorelief's geometry (src/lib/prd/rotorelief.ts): a ring per phase
// from the centre outwards, an arc per item, nothing overlapping.
// Run: npx tsx scripts/test/prd-rotorelief.ts
import assert from "node:assert/strict";
import { rotorelief } from "@/lib/prd/rotorelief";

const phases = [
  { key: "0", items: [{ id: "R0.1", status: "verified" as const }] },
  { key: "empty", items: [] },
  {
    key: "1",
    items: ["R1", "R2", "R3", "R4"].map((id) => ({ id, status: "not-started" as const })),
  },
  {
    key: "2",
    items: Array.from({ length: 18 }, (_, i) => ({ id: `R${i + 7}`, status: "built" as const })),
  },
];
const r = rotorelief(phases, { size: 280 });

assert.equal(r.size, 280);
assert.deepEqual(
  r.rings.map((ring) => ring.key),
  ["0", "1", "2"],
  "a phase with no items draws no ring",
);
assert.deepEqual(
  r.rings.map((ring) => ring.arcs.length),
  [1, 4, 18],
);
// Rings grow outwards, stay inside the box and outside the centre, and their
// strokes do not touch.
for (let i = 0; i < r.rings.length; i++) {
  const ring = r.rings[i];
  assert.ok(ring.radius - r.stroke / 2 >= r.hole - 0.01, "a ring leaves the centre free");
  assert.ok(ring.radius + r.stroke / 2 <= r.size / 2, "a ring stays inside the box");
  if (i > 0) {
    const inner = r.rings[i - 1];
    assert.ok(ring.radius - r.stroke / 2 > inner.radius + r.stroke / 2, "rings do not touch");
  }
}
// Every arc is a real path with finite numbers, and keeps its item.
for (const ring of r.rings) {
  for (const arc of ring.arcs) {
    assert.match(arc.d, /^M [\d.-]+ [\d.-]+ A [\d.]+ [\d.]+ 0 [01] 1 [\d.-]+ [\d.-]+$/);
    assert.ok(!/NaN|Infinity/.test(arc.d));
  }
}
assert.equal(r.rings[0].arcs[0].id, "R0.1");
assert.equal(r.rings[0].arcs[0].status, "verified");
// A single item on a ring is one near-full circle (large-arc flag set).
assert.match(r.rings[0].arcs[0].d, / 0 1 1 /);
// Arcs on a ring are distinct.
assert.equal(new Set(r.rings[2].arcs.map((a) => a.d)).size, 18);
// Nothing to draw: no rings, no crash.
assert.deepEqual(rotorelief([]).rings, []);

console.log("prd-rotorelief: ok");
