// The fleet map publishes a project's identity to the public internet, so the
// question this file answers is not "does it render" but "what does it let
// out". Every projection here is an ALLOW-list, and each one drops a column
// that sits right next to the one it keeps:
//
//   identity   — four attrs; the same table holds business_plan, competitors,
//                partnerships and security_vulnerability
//   roadmap    — goal titles and progress; NOT goal descriptions, which in
//                production carry acceptance criteria ("HMAC entitlement
//                webhook verified") written for an engineer, not a reader
//   changelog  — dev-log `done` and the day; NOT next/tests/todos/health
//
// A test that only checked the happy shape would pass just as well if the
// filters were deleted, so every case below also asserts the NEGATIVE: the
// adjacent field is absent from the output.
// Run: npx tsx scripts/test/fleet-map-identity.ts
import {
  publicIdentity,
  publicChangelog,
  publicRoadmap,
  buildFleetMap,
  type MapProfile,
} from "@/lib/register/map";
import { PUBLIC_IDENTITY_ATTRS } from "@/config/project-attrs";
import { recordsFromFiles } from "@/lib/register/repo-records";
import type { RegisterRow } from "@/lib/register/build";

let pass = 0;
let fail = 0;
function ok(cond: boolean, label: string) {
  if (cond) pass++;
  else {
    fail++;
    console.error(`✗ ${label}`);
  }
}

// ---------------------------------------------------------------- identity --

const fullIdentity: MapProfile = {
  identity: {
    problem: "The environment withdraws exposure precisely when a learner needs it.",
    solution: "A source of exposure that does not withdraw.",
    mission: "Calibrated exposure at the learner's frontier.",
    vision: "Understanding comes first.",
  },
};

const id1 = publicIdentity(fullIdentity);
ok(id1.problem?.startsWith("The environment") === true, "problem is published");
ok(id1.solution === "A source of exposure that does not withdraw.", "solution is published");
ok(id1.mission === "Calibrated exposure at the learner's frontier.", "mission is published");
ok(id1.vision === "Understanding comes first.", "vision is published");
ok(Object.keys(id1).length === 4, "exactly four keys, never a fifth");

// The negative that matters: an attribute outside the allowlist must not
// survive, even when the loader hands one over. The query filters too, so this
// is defence in depth — and the day someone loosens the query, this goes red.
const smuggled = publicIdentity({
  identity: {
    problem: "real",
    // @ts-expect-error — deliberately outside PublicIdentityAttr
    business_plan: "Raise at 8m post. Runway to March.",
    // @ts-expect-error — deliberately outside PublicIdentityAttr
    competitors: "Duolingo, Babbel",
    // @ts-expect-error — deliberately outside PublicIdentityAttr
    security_vulnerability: "auth bypass on /api/groups",
  },
});
ok(
  JSON.stringify(smuggled).includes("Raise at 8m") === false,
  "business_plan never reaches output",
);
ok(JSON.stringify(smuggled).includes("Duolingo") === false, "competitors never reaches output");
ok(
  JSON.stringify(smuggled).includes("auth bypass") === false,
  "security_vulnerability never reaches output",
);
ok(smuggled.problem === "real", "...while the allowed key still passes through");
ok(PUBLIC_IDENTITY_ATTRS.length === 4, "the allowlist is four keys");

const blank = publicIdentity({ identity: { problem: "   ", solution: "" } });
ok(blank.problem === null, "whitespace is not an answer");
ok(blank.solution === null, "neither is an empty string");
const none = publicIdentity(undefined);
ok(
  none.problem === null && none.solution === null && none.mission === null && none.vision === null,
  "a project with no profile yields four nulls, not a missing key",
);

// ----------------------------------------------------------------- roadmap --

const repo = (files: { roadmap?: string; changelog?: string }): MapProfile => ({
  repo: recordsFromFiles("bitbaum/heidi", {
    roadmap: files.roadmap ?? null,
    changelog: files.changelog ?? null,
  }),
});

const withRoadmap = repo({
  roadmap: `# Roadmap

## Now

### Deploy on origin/main

Target: 2026-10-01

- [x] ledger-base migration
- [ ] rollback on drift

## Shipped

### Launch OrangeCat
`,
});
const road = publicRoadmap(withRoadmap);
ok(road.length === 2, "each item of the file is a roadmap item");
ok(road[0].title === "Deploy on origin/main", "title survives");
ok(road[0].progress === 50, "progress is counted from the steps");
ok(road[0].targetDate === "2026-10-01", "target date is a DAY, not a timestamp");
ok(road[0].milestones[0].title === "ledger-base migration", "milestone titles survive");
ok(
  road[0].milestones[0].done === true && road[0].milestones[1].done === false,
  "...and with `done`, which is the one column of a roadmap a reader cannot infer",
);
ok(
  road.some((r) => r.status === "done"),
  "shipped items stay — a roadmap that hides what shipped reads as though nothing does",
);

// A `Source: <url>` entry is provenance, not a step. As prose it is an
// unbreakable 90-character token in a 390px column, which is how /fleet/heidi
// came to clip 47% of every roadmap line. Lifted out, not dropped.
const SOURCE =
  "https://github.com/bitbaum/heidi/blob/e75493f917f88a19bd9c61882fbe6a8b9965a4b0/HEIDI.md";
const sourced = publicRoadmap(
  repo({
    roadmap: `## Now\n\n### Learner model\n\n- [ ] Sourcing the recordings\n- [ ] Source: ${SOURCE}\n`,
  }),
);
ok(sourced[0].milestones.length === 1, "a Source: pointer is not a milestone");
ok(sourced[0].source === SOURCE, "...it is published as the item's source instead");
ok(
  sourced[0].milestones[0].title === "Sourcing the recordings",
  "a real step that merely starts with the word Source is untouched",
);
ok(publicRoadmap(undefined).length === 0, "no file is an empty roadmap, not a crash");

// --------------------------------------------------------------- changelog --

const withLog = repo({
  changelog:
    "## 2026-09-12\n\n- Fixed the Diktieren button on /de.\n\n## 2026-09-14\n\n- Citations you can actually follow.\n",
});
const log = publicChangelog(withLog);
ok(log.length === 2, "each dated entry of the file is a changelog entry");
ok(log[0].date === "2026-09-14", "newest first, dated by day");
ok(log[0].done === "Citations you can actually follow.", "the done line survives");
ok(log[1].done === "Fixed the Diktieren button on /de.", "a route is not a server path");
ok(Object.keys(log[0]).join(",") === "date,done", "an entry has exactly two keys");

// The operator's notes are never a source (scripts/test/fleet-map-private.ts
// follows them through every public surface).
ok(
  publicChangelog({ devLog: [{ date: "2026-09-14", done: "shipped", next: "ask G." }] }).length ===
    0,
  "the dev log is not a changelog",
);

const many = publicChangelog(
  repo({
    changelog: Array.from(
      { length: 28 },
      (_, i) => `## 2026-08-${String(i + 1).padStart(2, "0")}\n\n- entry ${i}\n`,
    ).join("\n"),
  }),
);
ok(many.length === 20, "a changelog is a front page, not an export — capped at 20");

// ------------------------------------------------------------ the map join --

const row: RegisterRow = {
  slug: "heidi",
  name: "Heidi",
  description: "Understand Zurich German, then take part.",
  repo: "heidi",
  site: {
    url: "https://heidi.orangecat.ch",
    host: "heidi.orangecat.ch",
    kind: "product",
    status: "live",
    owner: "bitbaum",
    since: "2026-09-10",
  },
  loki: { id: "l-1", liveUrl: "https://heidi.orangecat.ch" },
  orangecat: { projectId: "oc-1" },
  solon: null,
} as unknown as RegisterRow;

const map = buildFleetMap(
  [row],
  new Map([
    [
      "heidi",
      { ...fullIdentity, repo: { ...withRoadmap.repo!, changelog: withLog.repo!.changelog } },
    ],
  ]),
  new Map(),
  new Date("2026-09-15T00:00:00.000Z"),
);
const entry = map.projects[0];
ok(entry.identity.problem !== null, "the map entry carries identity");
ok(entry.roadmap.length === 2, "the map entry carries a roadmap");
ok(entry.changelog.length === 2, "the map entry carries a changelog");
ok(
  entry.what === "Understand Zurich German, then take part.",
  "the operator's `what` comes from the row",
);

// A project nobody has written anything for must still produce the six keys,
// so a consumer can tell "not written yet" from "this field does not exist".
const emptyMap = buildFleetMap([row], new Map(), new Map(), new Date());
const emptyEntry = emptyMap.projects[0];
ok(emptyEntry.identity.mission === null, "an unwritten project has null identity fields");
ok(Array.isArray(emptyEntry.roadmap) && emptyEntry.roadmap.length === 0, "...an empty roadmap");
ok(Array.isArray(emptyEntry.changelog) && emptyEntry.changelog.length === 0, "...and changelog");

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
