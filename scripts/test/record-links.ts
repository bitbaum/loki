// The roadmap and the changelog link to each other through `{#id}` tokens
// (bip-kit linkDevelopment). These cases pin what Loki does with them: the
// token never reaches a reader (the fleet profile printed "Events, end to end
// {#events}" before recordText existed), a step links to the changelog days
// that delivered it, and a changelog line names the step it delivered. And
// what leaves Loki for other sites carries the token as data, not in the text.
// Run: npx tsx scripts/test/record-links.ts
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { developmentProfileFromMap, linkDevelopment } from "@bitbaum/bip-kit";
import { mapForOtherSites, recordLinks, recordText } from "@/lib/register/record-links";
import { buildJourney } from "@/lib/register/roadmap-journey";
import { RoadmapJourney } from "@/components/public/RoadmapJourney";
import type { FleetMap, MapRoadmapItem } from "@/lib/register/map";

const roadmap: MapRoadmapItem[] = [
  {
    title: "Events, end to end {#events}",
    line: null,
    status: "in progress",
    progress: null,
    targetDate: null,
    milestones: [
      { title: "Pay the crew {#crew-pay}", done: true },
      { title: "Guests without an account", done: false },
    ],
    source: null,
  },
];
const changelog = [
  {
    date: "2026-10-07",
    done: "Pay your crew {#crew-pay}\nRefunds too {#crew-pay}\nA plain fix (#1240)",
  },
  { date: "2026-10-05", done: "The plan {#events}" },
];

assert.equal(recordText("Events, end to end {#events}"), "Events, end to end");
assert.equal(recordText("A plain fix (#1240)"), "A plain fix (#1240)", "PR numbers are not tokens");

const links = recordLinks(roadmap, changelog);
assert.deepEqual(
  links.deliveredIn("Pay the crew {#crew-pay}").map((c) => c.anchor),
  ["change-2026-10-07"],
  "two lines on one day are one link",
);
assert.equal(links.stepAnchor("Pay the crew {#crew-pay}"), "step-crew-pay");
assert.equal(links.stepAnchor("Guests without an account"), null);
assert.deepEqual(links.advances("Pay your crew {#crew-pay}"), [
  {
    goal: "Events, end to end",
    goalAnchor: "goal-events",
    step: "Pay the crew",
    stepAnchor: "step-crew-pay",
    done: true,
  },
]);
assert.equal(links.advances("The plan {#events}")[0].step, null, "a line may cite the goal itself");
assert.deepEqual(links.advances("A plain fix (#1240)"), []);

const html = renderToStaticMarkup(
  createElement(RoadmapJourney, { journey: buildJourney(roadmap), links }),
);
assert.ok(html.includes('id="step-crew-pay"'), "the step is an anchor the changelog links to");
assert.ok(html.includes('href="/changelog#change-2026-10-07"'), "the step links to its day");
assert.ok(!html.includes("{#"), "no token is printed");

// ── What leaves Loki: the map other sites read ───────────────────────────────
// A project's page on OrangeCat prints the map's strings as they come, as any
// reader of a public record may. On 2026-12-31 it showed 205 tokens for one
// project. The token leaves as data beside the text, never inside it.
const inside = {
  generatedAt: "2026-12-31T00:00:00.000Z",
  projects: [{ slug: "events", name: "Events", roadmap, changelog }],
} as unknown as FleetMap;
const before = JSON.stringify(inside);
const outside = JSON.parse(JSON.stringify(mapForOtherSites(inside)));
assert.ok(!JSON.stringify(outside).includes("{#"), "no token in any string that leaves Loki");
assert.equal(
  JSON.stringify(inside),
  before,
  "Loki's own pages still read the tokens: its own map is not changed",
);
assert.deepEqual(outside.projects[0].roadmap[0], {
  title: "Events, end to end",
  id: "events",
  line: null,
  status: "in progress",
  progress: null,
  targetDate: null,
  milestones: [
    { title: "Pay the crew", done: true, id: "crew-pay" },
    { title: "Guests without an account", done: false, id: null },
  ],
  source: null,
});
assert.deepEqual(outside.projects[0].changelog[0], {
  date: "2026-10-07",
  done: "Pay your crew\nRefunds too\nA plain fix (#1240)",
  refs: [["crew-pay"], ["crew-pay"], []],
});
// A site that draws through bip-kit finds the same links, now in the data.
const read = linkDevelopment(developmentProfileFromMap(outside, "events")!);
assert.deepEqual(
  read.goals[0].steps[0].deliveredIn.map((c) => c.anchor),
  ["change-2026-10-07", "change-2026-10-07"],
);
assert.equal(read.changes[0].lines[0].advances[0].stepAnchor, "step-crew-pay");
assert.equal(read.goals[0].deliveredIn.length, 3, "the goal's own line counts too");
assert.deepEqual(read.danglingRefs, []);
console.log("record-links: ok");
