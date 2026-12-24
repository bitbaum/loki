/**
 * What Home shows about work that did not start (lib/home-notices.ts), from
 * the one status model (lib/execution-status.ts).
 *
 * Owner's QA of the live Home, 2026-12-05: a lane's pre-push note, the
 * builder's session cap and "Heidi has not started yet" three times were all
 * "needs you" cards; a new person's saved first idea was a failure beside
 * "Install the desktop app".
 * Run: npx tsx scripts/test/home-notices.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { FailedCommand } from "@/lib/control-types";
import { EXECUTION_STATUS } from "@/lib/execution-status";
import { FAILURE_REMEDY, REMEDY_LABEL, remedyForFailure } from "@/lib/failure-remedy";
import {
  attentionErrorForPerson,
  failureTitle,
  homeFailureNotices,
  homeQueuedCard,
  showsBuilderSetup,
} from "@/lib/home-notices";

const T0 = Date.UTC(2026, 11, 5, 9, 0);
let n = 0;
const failed = (over: Partial<FailedCommand>): FailedCommand => ({
  id: `c${++n}`,
  tab: "Heidi",
  type: "dispatch",
  error: "Grok is not installed on the cloud builder, so nothing was started.",
  executedAt: new Date(T0 - n * 60_000).toISOString(),
  ...over,
});

const QUEUED = EXECUTION_STATUS["queued-for-loki"];
const OLD_QUEUED =
  "Could not dispatch to heidi: Injection failed: No runner is connected for this account, so nothing was started.";
const FULL =
  "5 agent sessions are already open on the cloud builder, which is as many as it runs at once. Close one you are not using, then try again.";
const HOOK =
  "The pre-push hook cannot pass in this sandbox; push with git push --no-verify once the lane is green.";

// ── (a) only what the person can act on is a card ───────────────────────────
{
  const { cards, queuedProjects } = homeFailureNotices([
    failed({ tab: "loki", error: HOOK }),
    failed({ tab: "loki", error: "worktree for lane Heidi~b1d5bd70 could not be created" }),
    failed({ tab: "orangecat", error: FULL }),
    failed({ tab: "Heidi" }),
  ]);
  assert.deepEqual(
    cards.map((c) => c.representative.tab),
    ["Heidi"],
    "an operator notice or the builder's own cap became a card",
  );
  assert.deepEqual(queuedProjects, [], "a full builder is not 'queued for Loki'");
}

// ── (b) saved for Loki is the calm card, under every wording, never a failure
{
  const { cards, queuedProjects } = homeFailureNotices([
    failed({ tab: "bakery", error: QUEUED.line }),
    failed({ tab: "bakery", error: OLD_QUEUED }),
    failed({ tab: "florist", error: "Cloud runner access is private for this account." }),
  ]);
  assert.equal(cards.length, 0, "a queue state was drawn as a failure");
  assert.deepEqual(queuedProjects.sort(), ["bakery", "florist"]);

  const card = homeQueuedCard(["bakery", "Bakery", "florist"]);
  assert.ok(card);
  assert.equal(card.title, QUEUED.label);
  assert.equal(card.line, QUEUED.line);
  assert.equal(card.projects.length, 2, "one project named twice on the card");
  assert.equal(homeQueuedCard([]), null, "a card with nothing queued");
  // What a person who has no builder reads: none of the operator's words.
  assert.doesNotMatch(
    `${card.title} ${card.line}`,
    /dispatch|inject|runner|builder|install|desktop app/i,
  );
}

// ── (c) the same thing about the same project is said once ──────────────────
{
  const notStarted = (id: string, minutesAgo: number, error: string) =>
    failed({
      id,
      tab: "Heidi",
      type: "inject",
      unverified: true,
      error,
      executedAt: new Date(T0 - minutesAgo * 60_000).toISOString(),
    });
  const { cards } = homeFailureNotices([
    notStarted("newest", 1, "delivered but agent did not pick up (try 3)"),
    failed({ id: "other", tab: "loki", executedAt: new Date(T0 - 2 * 60_000).toISOString() }),
    notStarted("middle", 3, "delivered but agent did not pick up (try 2)"),
    notStarted("oldest", 5, "delivered but agent did not pick up"),
  ]);
  assert.equal(cards.length, 2, "repeats that are not consecutive, or differ in a detail, stacked");
  const heidi = cards.find((c) => c.representative.tab === "Heidi")!;
  assert.equal(failureTitle(heidi.representative), "Heidi has not started yet");
  assert.equal(heidi.count, 3);
  assert.equal(heidi.representative.id, "newest", "the card must show the newest of its failures");
  assert.deepEqual([...heidi.dismissIds].sort(), ["middle", "newest", "oldest"]);
  assert.deepEqual(
    cards.map((c) => c.representative.id),
    ["newest", "other"],
    "cards are newest first",
  );
  // A different thing about the same project is still its own card.
  const two = homeFailureNotices([
    failed({ tab: "Heidi", type: "dispatch" }),
    failed({ tab: "Heidi", type: "launch_agent" }),
  ]).cards;
  assert.equal(two.length, 2);
  // Newest wins whatever order the rows arrive in.
  const reversed = homeFailureNotices([notStarted("old", 9, "x"), notStarted("new", 1, "y")])
    .cards[0]!;
  assert.equal(reversed.representative.id, "new");
}

// ── no remedy for a queue state, and nothing that says "Close one" ──────────
assert.equal(remedyForFailure(FULL), FAILURE_REMEDY.WAIT);
assert.equal(remedyForFailure(QUEUED.line), FAILURE_REMEDY.WAIT);
assert.equal(remedyForFailure(OLD_QUEUED), FAILURE_REMEDY.WAIT);
for (const label of Object.values(REMEDY_LABEL)) assert.doesNotMatch(label, /close one/i);
for (const s of Object.values(EXECUTION_STATUS)) assert.doesNotMatch(s.line, /close one/i);

// ── a project's "needs you" row ─────────────────────────────────────────────
assert.deepEqual(attentionErrorForPerson("Build failed: missing env var", false), {
  show: true,
  error: "Build failed: missing env var",
});
assert.deepEqual(
  attentionErrorForPerson(QUEUED.line, false),
  { show: false, error: null },
  "a run that is only queued is not a 'needs you' row",
);
assert.deepEqual(attentionErrorForPerson(FULL, true), { show: true, error: null });
assert.deepEqual(
  attentionErrorForPerson(HOOK, false),
  { show: true, error: null },
  "an operator notice must not be the row's words",
);
assert.deepEqual(attentionErrorForPerson(null, false), { show: true, error: null });

// ── no "install the desktop app" beside "you do not need to do anything" ────
// A new person: no cloud builder, no computer ever connected, first idea queued.
assert.equal(
  showsBuilderSetup({ queuedForLoki: true, cloudBuilderAllowed: false, runnerNeverSeen: true }),
  false,
);
assert.equal(
  showsBuilderSetup({ queuedForLoki: true, cloudBuilderAllowed: null, runnerNeverSeen: true }),
  false,
);
// Nothing queued: the setup row is the way forward, as before.
assert.equal(
  showsBuilderSetup({ queuedForLoki: false, cloudBuilderAllowed: false, runnerNeverSeen: true }),
  true,
);
// An account with a builder of its own still hears that it is offline.
assert.equal(
  showsBuilderSetup({ queuedForLoki: true, cloudBuilderAllowed: true, runnerNeverSeen: true }),
  true,
);
assert.equal(
  showsBuilderSetup({ queuedForLoki: true, cloudBuilderAllowed: false, runnerNeverSeen: false }),
  true,
);

// ── the screens use the model, and match no failure text themselves ─────────
const bar = readFileSync("src/components/control/AttentionBar.tsx", "utf8");
assert.match(bar, /homeFailureNotices\(/, "AttentionBar no longer filters through home-notices");
assert.ok(!/groupConsecutive/.test(bar), "AttentionBar groups consecutive rows on its own again");
assert.match(bar, /attentionErrorForPerson\(/);

const panel = readFileSync("src/components/control/ControlPanel.tsx", "utf8");
assert.match(panel, /<HomeQueued card=\{queuedCard\} \/>/, "Home does not draw the queued card");
assert.match(panel, /useHomeQueued\(data, runnerNeverSeen\)/);
assert.match(readFileSync("src/components/control/HomeQueued.tsx", "utf8"), /homeQueuedCard\(/);
assert.match(
  panel,
  /builderSetup &&\s*!\(data && data\.projects\.length === 0 && runnerNeverSeen/,
  "the builder banner is not gated on showsBuilderSetup",
);
assert.match(
  panel,
  /!onlyShared && builderSetup && \(\s*<ControlEmptyState/,
  '"isn\'t connected to its code yet" still shows beside the queued card',
);

const queuedCard = readFileSync("src/components/control/HomeQueued.tsx", "utf8");
assert.ok(
  !/Loki will start|A person at Loki|Queued for Loki/.test(queuedCard),
  "HomeQueued writes its own copy of the status's words",
);

const kickoff = readFileSync("src/components/projects/ProjectKickoff.tsx", "utf8");
assert.ok(
  !/Loki will start this for you|A person at Loki starts it/.test(kickoff),
  "ProjectKickoff has its own copy of the queued line again",
);
assert.match(kickoff, /EXECUTION_STATUS\["queued-for-loki"\]/);

const route = readFileSync("src/app/api/me/queued-work/route.ts", "utf8");
assert.match(
  route,
  /listQueuedBuilds\(\{ userId \}\)/,
  "the route must read this account's own work",
);
assert.ok(
  !/requester|prompt|ownerDetail/.test(route.slice(route.indexOf("export async function GET"))),
  "the person's queued-work read carries the operator's side",
);

console.log("home-notices: ok");
