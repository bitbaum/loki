/**
 * The record of prompts and commits against a real database (R138): a prompt
 * Loki sent is one row and not two, a commit finds its prompt, an item finds
 * both, a correction stays, and nobody reads another account's prompts.
 *
 * Only against a scratch database it was pointed at on purpose:
 *   TEST_DATABASE_URL=postgres://…@127.0.0.1:…/…scratch… npx tsx scripts/test/prompt-trace-db.ts
 */
import assert from "node:assert/strict";
import { isScratchDatabase } from "../../src/lib/prd-build/scratch";
import type { RecordedPrompt } from "../../src/lib/prompts/read";

const target = process.env.TEST_DATABASE_URL;
if (!target || !isScratchDatabase(target)) {
  console.log(
    "prompt-trace-db: SKIP — needs TEST_DATABASE_URL pointing at a scratch database on this machine.",
  );
  process.exit(0);
}
process.env.DATABASE_URL = target;

async function main() {
  const { ensureFixtureWorld } = await import("../prd-fixture-accounts");
  const { db } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  const { promptHistory, workCommits } = await import("@/db/schema");
  const trace = await import("@/db/queries/prompt-trace");

  const world = await ensureFixtureWorld("fixture-password-for-tests");
  const me = world.accounts.owner;
  const stranger = world.accounts["first-time"];
  await db.delete(workCommits).where(eq(workCommits.userId, me));
  await db.delete(promptHistory).where(eq(promptHistory.userId, me));

  const project = { id: world.ownerProjectId, name: "loki", dirPath: "/x/loki" };
  const where = { id: world.ownerProjectId, keys: ["loki"] };
  const at = (minutes: number) => new Date(Date.UTC(2026, 11, 23, 3, minutes));
  const prompt = (id: string, minutes: number, text: string, items: string[]): RecordedPrompt => ({
    key: `claude:s1:${id}`,
    ref: id,
    at: at(minutes).toISOString(),
    text,
    sender: "person",
    how: "typed",
    tool: "claude",
    sessionId: "s1",
    folder: "/x/loki",
    branch: "work",
    items,
  });

  // Loki sent it: the same words found in the log complete that row.
  await db.insert(promptHistory).values({
    userId: me,
    projectId: world.ownerProjectId,
    projectKey: "Loki",
    projectPath: "/x/loki",
    adapter: "claude",
    intent: "custom",
    customPrompt: "Finish  R74\nplease",
    resolvedPrompt: "Finish  R74\nplease",
    dispatchedAt: at(0),
  });
  const first = prompt("aaaaaaaa", 5, "Finish R74 please", ["R74"]);
  await trace.recordPrompt(me, project, "Box", first);
  await trace.recordPrompt(me, project, "Box", first);
  await trace.recordPrompt(me, project, "Box", prompt("bbbbbbbb", 10, "Then R137.3", ["R137.3"]));
  await trace.recordPrompt(me, project, "Box", prompt("cccccccc", 20, "Then rest", []));
  let all = await trace.listTracedPrompts(me, where);
  assert.deepEqual(
    all.prompts.map((p) => p.ref),
    ["cccccccc", "bbbbbbbb", "aaaaaaaa"],
    "newest first, each once",
  );
  await trace.recordPromptProgress(me, {
    key: first.key,
    model: "claude-opus-5-6",
    outputTokens: 900,
    lastAt: at(8).toISOString(),
  });

  // A commit that names its prompt, one that does not, and one read again.
  const commit = (n: string, minutes: number, subject: string, prd = "", ref = "") => ({
    sha: n.repeat(40),
    at: at(minutes).toISOString(),
    subject,
    folder: "/x/loki",
    branch: "work",
    prd,
    prompt: ref,
  });
  await trace.recordCommit(me, project, commit("1", 25, "feat: named", "R74", "aaaaaaaa"));
  await trace.recordCommit(me, project, commit("2", 12, "fix(r90): by time"));
  await trace.recordCommit(me, project, commit("2", 12, "fix(r90): by time"));
  const r74 = await trace.listTracedPrompts(me, where, { item: "R74" });
  assert.equal(r74.prompts.length, 1);
  assert.equal(r74.prompts[0]!.model, "claude-opus-5-6");
  assert.deepEqual(
    r74.prompts[0]!.commits.map((c) => [c.subject, c.promptBy]),
    [["feat: named", "trailer"]],
  );
  const r90 = await trace.listTracedPrompts(me, where, { item: "R90" });
  assert.deepEqual(
    r90.prompts.map((p) => p.ref),
    ["bbbbbbbb"],
    "the last prompt before the commit",
  );
  assert.equal(r90.prompts[0]!.commits[0]!.promptBy, "time");
  assert.equal((await trace.listTracedPrompts(me, where, { item: "R137" })).prompts.length, 1);
  assert.equal((await trace.listTracedPrompts(me, where, { item: "R13" })).prompts.length, 0);

  // The person's correction stays, and only theirs to make.
  const id = r90.prompts[0]!.id;
  assert.equal(await trace.setPromptItems(stranger, id, ["R1"]), false);
  assert.equal(await trace.setPromptItems(me, id, ["R61"]), true);
  assert.equal((await trace.listTracedPrompts(me, where, { item: "R61" })).prompts[0]!.id, id);
  assert.equal((await trace.listTracedPrompts(stranger, where)).prompts.length, 0);

  // Paging.
  all = await trace.listTracedPrompts(me, where, { before: at(15), limit: 1 });
  assert.equal(all.prompts[0]!.ref, "bbbbbbbb");
  console.log("prompt-trace-db: ok");
}
void main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
