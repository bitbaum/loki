// Starting a session for one PRD item (lib/prd/start; redesign PRD 0A, R5.2):
// what the session is told. Pure.
import assert from "node:assert/strict";
import {
  PRD_START_PROMPT_MAX,
  prdItemCanStart,
  prdItemPrompt,
  prdItemSessionTitle,
} from "../../src/lib/prd/start";
import { sessionsFromRuns } from "../../src/lib/prd/sessions";

const item = {
  id: "R12.1",
  title: "Machine telemetry and care",
  sections: ["7.3.1", "7.4"],
  mockups: "`min-machines-*`",
  tests: "with disk at 93% the card says so with the read time",
  stop: null,
  body: "- **R12.1** Machine telemetry and care (7.3.1): disk and swap in the heartbeat.",
};
const prompt = prdItemPrompt({
  slug: "loki-redesign",
  version: "5.9",
  versionWhen: "10 Dec 2026, 23:32",
  item,
  walkSet: "2026-12-redesign",
});
// Which item, of which version, and only that item.
assert.match(
  prompt,
  /^Build item R12\.1 of the PRD "loki-redesign" \(version 5\.9, 10 Dec 2026, 23:32\): Machine telemetry and care\./,
);
assert.match(prompt, /Build this item and nothing else/);
// Its own words from the PRD, as written.
assert.ok(prompt.includes(item.body));
assert.match(prompt, /Sections of the PRD it needs: 7\.3\.1, 7\.4\./);
assert.match(prompt, /Tests and evidence it must have: with disk at 93%/);
// The ID links the work to the item: commits, the pull request, the walk folder.
assert.match(prompt, /"\[R12\.1\] …"/);
assert.match(prompt, /docs\/walks\/2026-12-redesign\/R12\.1\//);
// It checks the PRD's version before it starts and before it says done (R5.8).
assert.match(prompt, /compare the PRD's version line/);
// It never tells the session to merge: how it ships is added by the server.
assert.doesNotMatch(prompt, /auto-merge|merge it/i);

// A long plan is cut at a line end, and the cut is said.
const long = prdItemPrompt({
  slug: "loki-redesign",
  version: "5.9",
  versionWhen: null,
  item: {
    ...item,
    body: Array.from(
      { length: 400 },
      (_, i) => `- line ${i} of the plan, with some words in it`,
    ).join("\n"),
  },
});
assert.ok(long.length <= PRD_START_PROMPT_MAX, `it fits (${long.length})`);
assert.match(long, /Cut here to fit\. Read the rest in the PRD's file/);
assert.doesNotMatch(long, /- line \d+ of the plan, with some wor\n/, "never cut inside a line");

// No plan text: said, not left blank.
assert.match(
  prdItemPrompt({ slug: "x", version: null, versionWhen: null, item: { ...item, body: null } }),
  /has no text for this item beyond its row/,
);
assert.equal(prdItemSessionTitle(item), "R12.1 · Machine telemetry and care");
assert.equal(prdItemCanStart("not-started"), true);
assert.equal(prdItemCanStart("held"), true);
assert.equal(prdItemCanStart("in-progress"), false, "work is already linked to it");
assert.equal(prdItemCanStart("verified"), false);

// A run that carries an item is a session on that item, for the page.
{
  const now = Date.parse("2026-12-11T00:10:00Z");
  const run = (item: string, slug: string, minutesAgo: number | null) => ({
    adapter: "claude",
    startedAt: new Date(now - 3_600_000),
    payload: {
      prdBuild: { slug, tab: "loki", item },
      model: "fable",
      oneOffChannel: "cloud",
      lastProgressAt:
        minutesAgo === null ? null : new Date(now - minutesAgo * 60_000).toISOString(),
    },
  });
  const sessions = sessionsFromRuns(
    [
      run("R12", "loki-redesign", 2),
      run("R13", "loki-redesign", 45),
      run("R1", "another-prd", 1),
      { adapter: "claude", startedAt: new Date(now), payload: {} },
    ],
    {
      slug: "loki-redesign",
      aiToolNames: { claude: "Claude Code" },
      machineName: (c) => (c === "cloud" ? "Loki Cloud" : "Computer"),
      now,
      workingWindowMs: 10 * 60_000,
    },
  );
  assert.deepEqual(
    sessions.map((s) => [s.itemId, s.state, s.aiTool, s.model, s.machine, s.claimedDone]),
    [
      ["R12", "working", "Claude Code", "fable", "Loki Cloud", false],
      ["R13", "idle", "Claude Code", "fable", "Loki Cloud", false],
    ],
  );
}
console.log("prd-start: ok");
