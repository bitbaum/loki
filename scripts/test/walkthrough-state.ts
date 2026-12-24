/**
 * One plan, two views (PRD compute-continuity R955): a piece that names a PRD
 * item takes its state from that item's evidence, never from the word in the
 * file; a switch that is off stays off; an item nobody drew is listed.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { builtPictures } from "@/lib/prd/status";
import { WalkthroughSchema, type Walkthrough } from "@/lib/walkthrough/model";
import { drawItemPrompt, buildPathPrompt, WALK_PROMPT_MAX } from "@/lib/walkthrough/prompts";
import { stateFromEvidence, withEvidence, type PlanItem } from "@/lib/walkthrough/state";

const base = WalkthroughSchema.parse(
  JSON.parse(fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8")),
);

// Evidence decides. The file's word survives only as "switched off", and only
// once the evidence says the thing is built.
assert.equal(stateFromEvidence("live", "not-started"), "proposal");
assert.equal(stateFromEvidence("proposal", "live"), "live");
assert.equal(stateFromEvidence("proposal", "in-progress"), "building");
assert.equal(stateFromEvidence("live", "held"), "building");
assert.equal(stateFromEvidence("proposal", "built"), "built");
assert.equal(stateFromEvidence("live", "verified"), "built");
assert.equal(stateFromEvidence("built-off", "live"), "built-off");
assert.equal(stateFromEvidence("built-off", "built"), "built-off");
assert.equal(stateFromEvidence("built-off", "not-started"), "proposal");

const p = (id: string, status: Walkthrough["paths"][number]["status"], item?: string) => ({
  ...base.paths[0]!,
  id,
  status,
  item,
});
const w: Walkthrough = {
  ...base,
  paths: [p("says-live", "live", "R1"), p("no-item", "live"), p("stranger", "live", "R99")],
};
const items: PlanItem[] = [
  { id: "R1", title: "One", status: "not-started", reason: "Nothing links to it." },
  { id: "R2", title: "Two", status: "live", reason: "Live." },
];
const planned = withEvidence(w, items);
// The file said "live"; nothing links to R1; the page says not built, and
// keeps what the file said so the disagreement can be read.
assert.equal(planned.walkthrough.paths[0]!.status, "proposal");
assert.deepEqual(planned.from["says-live"], {
  from: "evidence",
  item: "R1",
  reason: "Nothing links to it.",
  fileSays: "live",
});
// No item, or an item the PRD does not have: the file's word, and why.
assert.equal(planned.walkthrough.paths[1]!.status, "live");
assert.deepEqual(planned.from["no-item"], { from: "file", why: "no-item" });
assert.deepEqual(planned.from["stranger"], { from: "file", why: "item-not-in-prd" });
// R2 has no piece.
assert.deepEqual(planned.undrawn, [{ id: "R2", title: "Two" }]);

// A PRD that could not be read changes nothing and claims nothing.
const unread = withEvidence(w, null);
assert.equal(unread.walkthrough.paths[0]!.status, "live");
assert.deepEqual(unread.from["says-live"], { from: "file", why: "prd-unread" });
assert.deepEqual(unread.undrawn, []);

// A file may leave the word out for a path that names its item.
const bare = JSON.parse(JSON.stringify(base)) as { paths: Array<Record<string, unknown>> };
delete bare.paths[0]!.status;
assert.equal(WalkthroughSchema.parse(bare).paths[0]!.status, "proposal");
// And a file may not type the states only evidence gives... it may, harmlessly:
// evidence overrides them. What matters is that the build prompt stops asking.
const withItem = base.paths.find((x) => x.item)!;
const prompt = buildPathPrompt({ slug: "compute-continuity", path: withItem, changed: false });
assert.ok(prompt.includes(`[${withItem.item}]`), "the build prompt names the item for the title");
assert.ok(!prompt.includes(`set this path's "status"`), "it no longer asks for a typed status");
assert.ok(prompt.length <= WALK_PROMPT_MAX);
const draw = drawItemPrompt("compute-continuity", {
  id: "R950",
  title: "The analyzer watches live",
});
assert.ok(draw.includes('"item": "R950"') && draw.includes('no "status"'));
assert.ok(draw.length <= WALK_PROMPT_MAX);

// R955: this plan's own file types no state where an item is named; only a switch.
const typed = JSON.parse(
  fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8"),
) as { paths: Array<{ item?: string; status?: string }> };
for (const x of typed.paths)
  assert.ok(
    !x.item || x.status === undefined || x.status === "built-off",
    `${x.item} types a state`,
  );
// A file that says nothing disagrees with nothing.
const silent = withEvidence({ ...base, paths: [p("silent", "proposal", "R2")] }, items);
assert.deepEqual(silent.from["silent"], { from: "evidence", item: "R2", reason: "Live." });

// R954: the built page's pictures, by width, light first, beside a built piece only.
const url = (f: string) => `https://example.com/${f}`;
const pictures = builtPictures(
  ["README.md", "a-390-dark.png", "a-390-light.png", "a-1280-light.png", "a-13900.png"],
  url,
);
assert.deepEqual(pictures, {
  phone: [url("a-390-light.png"), url("a-390-dark.png")],
  wide: [url("a-1280-light.png")],
});
const shown = (status: PlanItem["status"]) =>
  withEvidence({ ...base, paths: [p("x", "proposal", "R2")] }, [{ ...items[1]!, status, pictures }])
    .from["x"];
const live = shown("live");
assert.deepEqual(live?.from === "evidence" && live.pictures, pictures);
assert.ok(!("pictures" in shown("not-started")!));

console.log("walkthrough-state: ok");
