// A handoff is kept once, with the right author or none, and without secrets.
// The author is the point: the next agent decides how far to trust "done" by
// who said it, so a guess is worse than "not recorded".
// Pure. Run: npx tsx scripts/test/session-handoff-log.ts
import assert from "node:assert/strict";
import {
  handoffAuthor,
  handoffMessageId,
  handoffRow,
  parseHandoff,
  withLatestHandoff,
} from "../../src/lib/session-handoff-log";
import { newestLinkedCheckpoint, readCheckpoint } from "../../src/lib/handoff-checkpoint";

const at = new Date("2026-12-23T09:00:00Z");
const run = {
  adapter: "codex",
  startedAt: new Date("2026-12-23T08:00:00Z"),
  finishedAt: null,
  payload: { model: "gpt-x" },
};

// ── who wrote it ────────────────────────────────────────────────────────────
assert.deepEqual(handoffAuthor({ at, run }), { agent: "codex", model: "gpt-x" });
assert.deepEqual(handoffAuthor({ at, run, activeAgents: ["codex", "codex"] }).agent, "codex");
assert.deepEqual(
  handoffAuthor({ at, run, activeAgents: ["claude"] }),
  { agent: "claude", model: null },
  "the tool seen in the tab wins, and does not borrow the other tool's model",
);
assert.deepEqual(
  handoffAuthor({ at, run: { ...run, finishedAt: new Date("2026-12-23T08:30:00Z") } }),
  { agent: null, model: null },
  "a run that ended before the handoff did not write it",
);
assert.deepEqual(
  handoffAuthor({ at, run: { ...run, startedAt: new Date("2026-12-23T09:30:00Z") } }).agent,
  null,
  "nor did one that began after it",
);
assert.equal(handoffAuthor({ at, activeAgents: ["claude", "codex"] }).agent, null, "no guessing");

// ── one row per handoff ─────────────────────────────────────────────────────
const report = { tab: "Shop~0a1b2c3d", done: "Built the cart.", next: "Test it.", tests: "green" };
const author = { agent: "codex", model: "gpt-x" };
const row = handoffRow("u", report, author, at);
assert.ok(row);
assert.equal(row.re, "shop", "a one-off session's handoff belongs to its project");
assert.equal(
  row.msgId,
  handoffMessageId({ ...report, done: " Built the cart. " }),
  "a heartbeat pushing the same words again is the same handoff",
);
assert.notEqual(row.msgId, handoffMessageId({ ...report, next: "Ship it." }));
assert.equal(handoffRow("u", { tab: "shop", tests: "green" }, author, at), null);
const secret = handoffRow("u", { tab: "shop", done: "key ck_" + "x".repeat(30) }, author, at);
assert.ok(secret && !secret.body.includes("xxxxxxxx"), "a credential never reaches the store");

const entry = parseHandoff(row);
assert.ok(entry);
assert.equal(entry.agent, "codex");
assert.equal(entry.at, at.toISOString());
assert.equal(parseHandoff({ body: "not json", ts: "" }), null);
assert.equal(parseHandoff({ body: "{}", ts: "" }), null);

// ── the live row fills in only what was not kept ────────────────────────────
assert.equal(withLatestHandoff([entry], { ...report, at }).length, 1);
const older = withLatestHandoff([entry], {
  tab: "shop",
  done: "Drew the page.",
  at: new Date("2026-12-20T09:00:00Z"),
});
assert.deepEqual(
  older.map((e) => [e.done, e.agent]),
  [
    ["Built the cart.", "codex"],
    ["Drew the page.", null],
  ],
);
assert.deepEqual(withLatestHandoff([], null), []);

// ── the repository's checkpoint ─────────────────────────────────────────────
const agents = `
[plan](docs/handoffs/2026-11-12-build.md) and [state](docs/handoffs/2026-12-16-state-and-next.md),
[older](docs/handoffs/2026-11-15-map.md), [undated](docs/handoffs/README.md)`;
assert.equal(newestLinkedCheckpoint(agents), "docs/handoffs/2026-12-16-state-and-next.md");
assert.equal(newestLinkedCheckpoint("# Repo"), null);

async function main() {
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    asked.push(url);
    if (url.includes("raw.githubusercontent.com")) return new Response("", { status: 404 });
    return new Response(url.endsWith("AGENTS.md") ? agents : "x".repeat(9000));
  }) as unknown as typeof fetch;
  const found = await readCheckpoint("https://github.com/bitbaum/shop.git", fetcher);
  assert.equal(found?.path, "docs/handoffs/2026-12-16-state-and-next.md");
  assert.equal(found?.truncated, true);
  assert.ok(found?.url.startsWith("https://git.orangecat.ch/"), "linked where it was read");
  assert.equal(asked.length, 4, "GitHub first, the mirror after, for each of two files");

  const down = (async () => {
    throw new Error("offline");
  }) as unknown as typeof fetch;
  assert.equal(await readCheckpoint("https://github.com/bitbaum/shop", down), null);
  assert.equal(await readCheckpoint(null, down), null);
  console.log("session-handoff-log: all passed");
}
void main();
