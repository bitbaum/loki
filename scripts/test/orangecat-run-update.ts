/**
 * A run OrangeCat started comes back to OrangeCat: what the message says for
 * each way a run ends, that a failed post is tried again and never throws, and
 * that every close path sends it.
 *
 * Run: npx tsx scripts/test/orangecat-run-update.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

async function main() {
  // The module logs through the database client, which wants an address to load.
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const {
    closedRunState,
    newOrangeCatOrigin,
    orangeCatOriginOf,
    runUpdateBody,
    tellOrangeCatAboutRun,
  } = await import("../../src/lib/integrations/orangecat-run-update");

  const actorId = "00000000-0000-4000-8000-000000000000";
  const origin = newOrangeCatOrigin({ actorId, task: "a".repeat(300), ref: "todo:7" });
  assert.equal(origin.task.length, 200);
  const payload = { projectKey: "bakery", projectPath: "/x", orangecat: origin };
  assert.deepEqual(orangeCatOriginOf(payload), origin, "read back as it was kept");
  assert.equal(orangeCatOriginOf({ projectKey: "x" }), null);
  assert.equal(orangeCatOriginOf(null), null);
  assert.equal(newOrangeCatOrigin({ actorId, task: "x" }).ref, null);

  const run = {
    id: "11111111-1111-4111-8111-111111111111",
    projectId: "22222222-2222-4222-8222-222222222222",
    projectKey: "bakery",
    payload: { ...payload, resultText: "Added the menu. ".repeat(100) },
    summary: null,
    outcome: "success" as const,
  };
  const now = new Date("2026-12-24T06:00:00.000Z");
  const body = runUpdateBody(run, origin, "done", { now });
  assert.deepEqual(Object.keys(body), [
    "actorId",
    "issuedAt",
    "runId",
    "state",
    "project",
    "task",
    "summary",
    "url",
    "ref",
  ]);
  assert.equal(body.issuedAt, "2026-12-24T06:00:00.000Z");
  assert.deepEqual(body.project, { id: run.projectId, name: "bakery" });
  assert.equal((body.summary as string).length, 1000);
  assert.match(body.url as string, /^https:\/\/.+run=11111111-/);
  assert.equal(body.ref, "todo:7");
  const silent = { ...run, payload, outcome: "timeout" as const };
  assert.equal(runUpdateBody(silent, origin, "failed").summary, null);
  const partly = runUpdateBody({ ...run, outcome: "partial" }, origin, "done");
  assert.match(partly.summary as string, /^Partly done\. Added the menu/);
  const asks = runUpdateBody(run, origin, "needs_you", { question: "Allow npm install?" });
  assert.equal(asks.summary, "Allow npm install?");

  assert.deepEqual(
    ["success", "partial", "user_abort", "error", "timeout", "hang", "unconfirmed", null].map(
      closedRunState,
    ),
    ["done", "done", "stopped", "failed", "failed", "failed", "failed", "failed"],
  );

  // Two failures, then taken: three posts, each to the agreed door.
  const paths: string[] = [];
  const down = { ok: false as const, status: 502, error: "OrangeCat answered 502" };
  await tellOrangeCatAboutRun(run, "done", {
    waits: [0, 0, 0],
    post: async (path) => {
      paths.push(path);
      return paths.length < 3 ? down : { ok: true, status: 200, body: "" };
    },
  });
  assert.deepEqual(paths, Array(3).fill("/api/integrations/loki/run-update"));

  let refused = 0;
  await tellOrangeCatAboutRun(run, "done", {
    waits: [0, 0],
    post: async () => (refused++, { ok: false, status: 400, error: "invalid body" }),
  });
  assert.equal(refused, 1, "a message the door refuses is not sent again");

  await tellOrangeCatAboutRun(run, "done", {
    post: async () => {
      throw new Error("broken");
    },
  });
  await tellOrangeCatAboutRun({ ...run, payload: null }, "done", {
    post: async () => assert.fail("a run nobody on OrangeCat started was posted"),
  });

  // The run ended while "needs you" waited for its next try: it is not sent
  // after the end, which it would replace on the other side.
  let late = 0;
  await tellOrangeCatAboutRun(run, "needs_you", {
    waits: [0, 0],
    stillTrue: async () => false,
    post: async () => (late++, down),
  });
  assert.equal(late, 1);
  assert.equal(runUpdateBody(run, origin, "working").summary, null);

  // Every close goes through notifyRunClosed (one-off-close.ts holds that),
  // except the two a person presses, which send it themselves.
  const read = (f: string) => readFileSync(f, "utf8");
  assert.match(
    read("src/lib/orchestration/notify-close.ts"),
    /void tellOrangeCatRunClosed\(run\);\n {2}try/,
  );
  for (const f of ["src/db/queries/run-cancel.ts", "src/db/queries/stop-run.ts"])
    assert.match(read(f), /void tellOrangeCatRunClosed\(closed\)/, f);
  assert.match(
    read("src/lib/orchestration/notify-question.ts"),
    /tellOrangeCatAboutRun\(run, "needs_you"/,
  );
  console.log("orangecat run update: ok");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
