/**
 * A plan drawn from an idea, for a project with no code
 * (src/lib/walkthrough/draft.ts): what a model returns is checked, small slips
 * are left out and never repaired by inventing, and nothing in it can claim to
 * be built.
 */
import assert from "node:assert/strict";
import {
  DRAFT_SYSTEM,
  draftUser,
  ideaRepoPath,
  isIdeaRepoPath,
  parseDraft,
} from "@/lib/walkthrough/draft";
import { changedPlaces } from "@/lib/walkthrough/parts";

const screen = (title: string) => ({
  blocks: [
    { kind: "title", text: title },
    { kind: "row", label: "Tuesday", value: "" },
    { kind: "button", label: "Book a table", style: "primary" },
  ],
});
const path = (id: string, over: object = {}) => ({
  id,
  title: `Do ${id}`,
  status: "live",
  item: "R1",
  want: "I want to do it.",
  steps: [{ does: "Open the page", why: "It is where the thing is." }],
  ask: null,
  phone: screen("Flux"),
  desktop: screen("Flux wide"),
  ...over,
});
const answer = (paths: unknown[]) =>
  `Here is the plan:\n\`\`\`json\n${JSON.stringify({ title: " Flux ", intro: "A bar's page.", paths })}\n\`\`\``;

// Wrapped in prose and a fence, with an empty optional value and a null: still a plan.
const ok = parseDraft(answer([path("see-week"), path("book-table")]));
assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 200));
if (ok.ok) {
  assert.equal(ok.walkthrough.title, "Flux");
  const first = ok.walkthrough.paths[0]!;
  // A model cannot say something is built, name a PRD item, or add a wide screen nobody asked for.
  assert.equal(first.status, "proposal");
  assert.equal(first.item, undefined);
  assert.equal(first.desktop, undefined);
  assert.equal(first.ask, undefined);
  // The empty value is left out, not filled in.
  assert.deepEqual(first.phone.blocks[1], { kind: "row", label: "Tuesday" });
}

// A path that does not fit is left out; the plan stands when enough do.
const partly = parseDraft(
  answer([path("a-one"), path("b-two"), path("broken", { steps: [] }), path("a-one")]),
);
assert.equal(partly.ok && partly.walkthrough.paths.length, 2);

// Too few that fit: not a plan, and the reason names what was wrong.
const thin = parseDraft(answer([path("only"), path("bad", { phone: { blocks: [] } })]));
assert.equal(thin.ok, false);
if (!thin.ok) assert.match(thin.reason, /phone/);
assert.equal(parseDraft("I cannot do that.").ok, false);
assert.equal(parseDraft("{ not json").ok, false);

// What is sent: the person's words, cut to size, and rules against inventing.
assert.ok(draftUser("Flux", "x".repeat(5000)).length < 1700);
assert.match(DRAFT_SYSTEM, /Do not invent prices, opening hours/);
assert.match(DRAFT_SYSTEM, /Add nothing the person did not ask for/);
assert.equal(isIdeaRepoPath(ideaRepoPath("abc")), true);
assert.equal(isIdeaRepoPath("owner/repo"), false);

// A line added above a button marks the line, not the button that moved.
const was = {
  blocks: [
    { kind: "title" as const, text: "A" },
    { kind: "button" as const, label: "Go" },
  ],
};
const now = {
  blocks: [
    { kind: "title" as const, text: "A" },
    { kind: "text" as const, text: "New line" },
    { kind: "button" as const, label: "Go" },
  ],
};
assert.deepEqual(changedPlaces(was, now), [1]);
// Two identical parts, one added: one is new.
assert.deepEqual(changedPlaces(was, { blocks: [...was.blocks, was.blocks[1]!] }), [2]);

console.log("walkthrough-draft: ok");
