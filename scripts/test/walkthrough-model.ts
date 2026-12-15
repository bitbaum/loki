/**
 * A walkthrough is data a model may rewrite, so the checks that stand between
 * a model's answer and the page are tested here: the committed walkthrough
 * fits the shape, a revision cannot rename a path or its PRD item, a broken
 * answer is refused, and "what changed" names the right part.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  WalkthroughSchema,
  changedParts,
  replacePath,
  tally,
  type WalkPath,
} from "@/lib/walkthrough/model";
import { parseRevision, reviseUser, COMMENT_MAX } from "@/lib/walkthrough/revise";

const root = path.resolve(__dirname, "..", "..");
const prdDir = path.join(root, "docs", "prd");
let seen = 0;
for (const slug of fs.readdirSync(prdDir)) {
  const file = path.join(prdDir, slug, "WALKTHROUGH.json");
  if (!fs.existsSync(file)) continue;
  seen++;
  const parsed = WalkthroughSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
  assert.ok(
    parsed.success,
    `${slug}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues[0])}`,
  );
  // Every path that names a PRD item names one the PRD has.
  const prd = fs.readFileSync(path.join(prdDir, slug, "PRD.md"), "utf8");
  for (const p of parsed.data.paths)
    if (p.item)
      assert.ok(prd.includes(`**${p.item}**`), `${slug}/${p.id}: ${p.item} is not in the PRD`);
}
assert.ok(seen >= 1, "no committed walkthrough was checked");

const w = WalkthroughSchema.parse(
  JSON.parse(fs.readFileSync(path.join(prdDir, "compute-continuity", "WALKTHROUGH.json"), "utf8")),
);
const t = tally(w);
assert.equal(t.live + t["built-off"] + t.proposal, w.paths.length);

const was: WalkPath = w.paths[0]!;

// A good revision is accepted, and cannot move the id, the status or the item.
const renamed = {
  ...was,
  id: "something-else",
  status: "proposal",
  item: "R1",
  title: "See my machines",
};
const good = parseRevision("Here you go:\n```json\n" + JSON.stringify(renamed) + "\n```", was);
assert.ok(good.ok);
if (good.ok) {
  assert.equal(good.path.id, was.id);
  assert.equal(good.path.status, was.status);
  assert.equal(good.path.item, was.item);
  assert.equal(good.path.title, "See my machines");
  assert.deepEqual(changedParts(was, good.path), ["the wording"]);
  const next = replacePath(w, good.path, was.id);
  assert.ok(
    next && next.paths[0]!.title === "See my machines" && next.paths.length === w.paths.length,
  );
}
assert.equal(replacePath(w, was, "no-such-path"), null);

// Braces inside a string do not end the object early.
const braces = { ...was, want: "I want {this} and }that{ to work." };
const b = parseRevision(JSON.stringify(braces), was);
assert.ok(b.ok && b.path.want.includes("}that{"));

// Refused: no data, broken data, an unknown block, a card in a card, two emphasised cards.
assert.equal(parseRevision("I cannot do that.", was).ok, false);
assert.equal(parseRevision('{"title": ', was).ok, false);
const bad = (phone: unknown) => parseRevision(JSON.stringify({ ...was, phone }), was).ok;
assert.equal(bad({ blocks: [{ kind: "iframe", src: "https://example.com" }] }), false);
assert.equal(
  bad({
    blocks: [{ kind: "card", blocks: [{ kind: "card", blocks: [{ kind: "title", text: "x" }] }] }],
  }),
  false,
);
const hot = { kind: "card", emphasis: true, blocks: [{ kind: "title", text: "x" }] };
assert.equal(bad({ blocks: [hot, hot] }), false);
assert.equal(bad({ blocks: [hot] }), true);
assert.equal(bad({ blocks: [] }), false);

// A long comment is cut, not sent whole.
assert.ok(
  reviseUser(was, "x".repeat(COMMENT_MAX * 3)).length <
    JSON.stringify(was).length + COMMENT_MAX + 80,
);

// The screen shown on a wide display changed, and is reported as that.
const wide = { ...was, desktop: { blocks: [{ kind: "title" as const, text: "Compute, wide" }] } };
assert.deepEqual(changedParts(was, wide), ["the wide screen"]);

console.log(
  `✓ walkthrough-model: ${seen} committed walkthrough(s) fit; a revision is checked and pinned`,
);

// The words an agent gets fit the door they go through, with the path as last left.
import { WALK_PROMPT_MAX, buildPathPrompt, drawWalkthroughPrompt } from "@/lib/walkthrough/prompts";
for (const p of w.paths) {
  const prompt = buildPathPrompt({ slug: "compute-continuity", path: p, changed: true });
  assert.ok(prompt.length <= WALK_PROMPT_MAX, `${p.id}: ${prompt.length} characters`);
  assert.ok(prompt.includes(p.id) && prompt.includes(JSON.stringify(p.steps[0]!.does)));
  assert.ok(prompt.includes("write it into docs/prd/compute-continuity/WALKTHROUGH.json"));
}
assert.ok(
  !buildPathPrompt({ slug: "s", path: w.paths[0]!, changed: false }).includes("owner changed"),
);
assert.ok(drawWalkthroughPrompt("shop").length <= WALK_PROMPT_MAX);

// A comment on one part may change only the screen it is on.
import { keepToScreen, targetBlock } from "@/lib/walkthrough/revise";
{
  const target = { screen: "phone" as const, block: 0 };
  assert.deepEqual(targetBlock(was, target), was.phone.blocks[0]);
  assert.equal(targetBlock(was, { screen: "phone", block: 99 }), null);
  assert.ok(reviseUser(was, "bigger", target).includes("block 1"));
  // The model also rewrote the title and the steps: only the phone screen is taken.
  const greedy = {
    ...was,
    title: "Something else",
    steps: [{ does: "A new step.", why: "Nobody asked for it." }],
    phone: { blocks: [{ kind: "title" as const, text: "Your machines" }] },
  };
  const held = keepToScreen(was, greedy, "phone");
  assert.equal(held.title, was.title);
  assert.deepEqual(held.steps, was.steps);
  assert.deepEqual(held.phone, greedy.phone);
  assert.deepEqual(changedParts(was, held), ["the phone screen"]);
  // A path with no wide screen is left alone when a model invents none.
  const noWide = { ...was, desktop: undefined };
  assert.deepEqual(keepToScreen(noWide, noWide, "desktop"), noWide);
}
