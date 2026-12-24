/**
 * Every number on a drawing says where it comes from (PRD compute-continuity
 * R953): measured, with its source, or marked as an example.
 */
import assert from "node:assert/strict";
import { isExample, keepSources, measuredOn } from "@/lib/walkthrough/figures";
import { PathSchema, type Leaf, type WalkPath } from "@/lib/walkthrough/model";
import { parseRevision } from "@/lib/walkthrough/revise";

const text = (words: string): Leaf => ({ kind: "text", text: words });
for (const words of ["136 runs", "about €8 a month", "CHF 0", "59% of run time", "Sent 9 days ago"])
  assert.equal(isExample(text(words)), true, words);
// A name or a step's number is not a figure.
for (const words of ["g-latitudee7470", "Open it", "1. Open it. 2. Sign in."])
  assert.equal(isExample(text(words)), false, words);
assert.equal(isExample({ kind: "row", label: "Spend at most", value: "CHF 10" }), true);

const source = {
  what: "Runs on GitHub, this repository",
  period: "8 to 15 December 2026",
  readAt: "2026-12-15",
  href: "https://example.com/runs",
};
const measured: Leaf = { kind: "big", text: "136 runs", source };
assert.equal(isExample(measured), false);

const was: WalkPath = PathSchema.parse({
  id: "see-it",
  title: "See it",
  want: "I want to see it.",
  steps: [{ does: "Open it", why: "To see it." }],
  phone: { blocks: [{ kind: "card", blocks: [measured] }, text("12 changes")] },
});
assert.deepEqual(measuredOn(was.phone), [{ words: "136 runs", source }]);
// An address that is neither the web nor this product's page does not fit.
for (const href of ["javascript:alert(1)", "//evil.example", "http://example.com"])
  assert.equal(
    PathSchema.safeParse({
      ...was,
      phone: { blocks: [{ ...measured, source: { ...source, href } }] },
    }).success,
    false,
    href,
  );

// A model measured nothing: a source it adds, moves to other words or rewrites is taken off.
const answer = (blocks: unknown[]) => {
  const r = parseRevision(JSON.stringify({ ...was, phone: { blocks } }), was);
  assert.ok(r.ok);
  return measuredOn(r.path.phone).map((m) => m.words);
};
assert.deepEqual(answer([measured]), ["136 runs"]);
assert.deepEqual(answer([{ ...measured, text: "900 runs" }]), []);
assert.deepEqual(answer([{ kind: "text", text: "12 changes", source }]), []);
assert.deepEqual(answer([{ ...measured, source: { ...source, what: "Something else" } }]), []);
assert.deepEqual(measuredOn(keepSources(null, was).phone), []);

console.log("walkthrough-figures: ok");
