// A project's Sessions tab (lib/project-sessions; redesign PRD 6.4): the
// true state, the AI tool, the model and the machine by its own name. Pure.
import assert from "node:assert/strict";
import {
  foldRepeats,
  projectSessionRows,
  projectSessionsBadge,
} from "../../src/lib/project-sessions";

const now = Date.parse("2026-12-10T21:45:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const base = {
  projectKey: "loki",
  provider: "claude",
  model: null as string | null,
  title: null as string | null,
  stopped: null,
  waitingReason: null,
};
const rows = projectSessionRows({
  now,
  projectKeys: ["Loki"],
  aiToolNames: { claude: "Claude Code", grok: "Grok" },
  machineNames: { cloud: "Loki Cloud", local: "g-latitudee7470" },
  sessions: [
    {
      ...base,
      id: "cloud:loki~a",
      tab: "loki~a",
      machine: "cloud",
      title: "Name sessions after their task",
      state: "done",
      liveness: "ended",
      lastActivityAt: ago(30 * 3_600_000),
      openUrl: null,
    },
    {
      ...base,
      id: "local:loki~b",
      tab: "loki~b",
      machine: "local",
      provider: "grok",
      title: "Continuation slice 1",
      state: "working",
      liveness: "live_pty",
      lastActivityAt: ago(20_000),
      openUrl: "/terminal?source=machine&tab=loki~b",
    },
    {
      ...base,
      id: "cloud:loki~c",
      tab: "loki~c",
      machine: "cloud",
      model: "fable",
      title: "Dev Loki brief",
      state: "idle",
      liveness: "ended_resumable",
      lastActivityAt: ago(40 * 60_000),
      stopped: { why: "not-answering" as const, at: ago(40 * 60_000) },
      openUrl: "/terminal?source=cloud&tab=loki~c",
    },
    {
      ...base,
      id: "cloud:loki~d",
      tab: "loki~d",
      machine: "cloud",
      provider: null,
      state: "waiting",
      liveness: "live_pty",
      lastActivityAt: ago(5 * 60_000),
      openUrl: "/terminal?source=cloud&tab=loki~d",
    },
    // Another project's session is not this project's.
    {
      ...base,
      id: "cloud:heidi",
      tab: "heidi",
      projectKey: "heidi",
      machine: "cloud",
      state: "working",
      liveness: "live_pty",
      lastActivityAt: ago(1000),
      openUrl: null,
    },
  ],
});

// What needs the person first, then what is working, then the rest by time.
assert.deepEqual(
  rows.map((r) => [r.name, r.state]),
  [
    ["Untitled session, 10 Dec", "Asking you"],
    ["Continuation slice 1", "Working"],
    ["Dev Loki brief", "Ended"],
    ["Name sessions after their task", "Finished"],
  ],
);
// The machine by its own name; the AI tool by its name; the model when recorded.
assert.equal(rows[1]!.where, "Grok · g-latitudee7470");
assert.equal(rows[2]!.where, "Claude Code · fable · Loki Cloud");
// Nothing is a default: an AI tool that was not recorded says so.
assert.equal(rows[0]!.where, "AI tool not recorded · Loki Cloud");
assert.equal(rows[1]!.when, "now");
assert.equal(rows[0]!.when, "5 min ago");
assert.equal(rows[2]!.when, "40 min ago");
assert.match(rows[3]!.when, /^\w{3} \d\d:\d\d$/);
// A session Loki stopped itself says why.
assert.equal(rows[2]!.why, "Stopped by Loki: it had stopped answering");
assert.equal(rows[2]!.live, false);
assert.equal(rows[1]!.href, "/terminal?source=machine&tab=loki~b");
for (const r of rows)
  assert.doesNotMatch(`${r.where} ${r.state}`, /your computer|this computer|engine/i);

// The Terminal's words for what it waits for; a quiet one says how long.
const one = (over: Partial<Parameters<typeof projectSessionRows>[0]["sessions"][number]>) =>
  projectSessionRows({
    now,
    projectKeys: ["loki"],
    aiToolNames: {},
    machineNames: { cloud: "Loki Cloud", local: "g-latitudee7470" },
    sessions: [
      {
        ...base,
        id: "cloud:loki~e",
        tab: "loki~e",
        machine: "cloud",
        state: "idle",
        liveness: "live_pty",
        lastActivityAt: ago(40 * 60_000),
        ...over,
      },
    ],
  })[0]!;
assert.equal(one({}).state, "Idle for 40 min");
assert.equal(one({}).when, "", "the state already says how long");
assert.equal(one({ lastActivityAt: ago(20_000) }).state, "Ready");
assert.equal(one({ lastActivityAt: ago(3 * 3_600_000) }).state, "Idle for 3 h");
assert.equal(
  one({ state: "waiting", waitingReason: "permission" }).state,
  "Waiting for your approval",
);
assert.equal(one({ state: "waiting", waitingReason: "limit" }).state, "AI usage ran out");
// A brief's path is never a name.
assert.doesNotMatch(
  one({ title: "Causius round 5. Read /home/ubuntu/.loki/briefs/causius-v2" }).name,
  /\//,
);

// A failed one says why, not only that it failed.
const failed = one({
  state: "failed",
  liveness: "ended_resumable",
  ended: { tab: "loki~e", why: "crash", at: ago(60_000), outOfMemory: true, unexpected: true },
});
assert.equal(failed.tone, "bad");
assert.equal(failed.why, "ran out of memory");
// The same task ending the same way again is one row with a count.
const again = foldRepeats([failed, { ...failed, id: "x" }, { ...failed, id: "y", name: "Other" }]);
assert.deepEqual(
  again.map((r) => [r.id, r.times]),
  [
    [failed.id, 2],
    ["y", 1],
  ],
);

assert.equal(projectSessionsBadge(rows), "1 asking you");
assert.equal(projectSessionsBadge(rows.filter((r) => r.tone !== "attention")), "1 working");
assert.equal(projectSessionsBadge([]), null);
console.log("project-sessions: ok");
