/**
 * A site review starts on the runner, never in an AI session (R134 item 1a).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PENDING_COMMAND_TYPES,
  FLEET_RUNNER_COMMAND_TYPES,
} from "../../src/lib/pending-command-contract";
import { reviewWaitReason, reviewWasCutOff } from "../../src/lib/inspection/wait-reason";
import { isTestFixtureText } from "../../src/lib/test-fixture";
import { askPatiently } from "../inspection-worker";
import { validateCommand } from "../../desktop/src/main/command-validator";

assert.ok((PENDING_COMMAND_TYPES as readonly string[]).includes("review_run"));
assert.ok((FLEET_RUNNER_COMMAND_TYPES as readonly string[]).includes("review_run"));

const route = readFileSync("src/app/api/projects/[id]/reviews/route.ts", "utf8");
assert.match(route, /queueReviewWorker/);
assert.doesNotMatch(route, /injectPrompt/);
assert.doesNotMatch(route, /inspectionPrompt/);

const poller = readFileSync("desktop/src/main/poller.ts", "utf8");
assert.match(poller, /case 'review_run'/);
assert.match(poller, /startReviewWorker/);

const ok = validateCommand({
  type: "review_run",
  payload: {
    reviewId: "a59c5c05-0000-4000-8000-000000000001",
    endpoint: "https://loki.example/api/reviews/a/worker",
    token: "review-token-value-ok",
    source: "https://loki.example/inspection-worker.mjs",
  },
});
assert.equal(ok.ok, true);

assert.equal(
  reviewWaitReason({
    workerState: "starting",
    heartbeatAt: null,
    createdAt: new Date(Date.now() - 31_000),
    nowMs: Date.now(),
  })?.includes("30 seconds"),
  true,
);
assert.equal(
  reviewWaitReason({
    workerState: "starting",
    heartbeatAt: null,
    createdAt: new Date(),
    nowMs: Date.now(),
  }),
  null,
);
assert.equal(isTestFixtureText("QA TEST delete me 2"), true);
assert.equal(isTestFixtureText("Please fix the footer"), false);
assert.equal(isTestFixtureText("Testing 123"), true);
assert.equal(isTestFixtureText("TEST from the QA bot, please ignore"), true);
assert.equal(isTestFixtureText("TEST NOTE from the walk of 3 November"), true);
assert.equal(isTestFixtureText("Test from the phone fails"), false);
assert.equal(isTestFixtureText("This is just a test."), true);
assert.equal(isTestFixtureText("Test the contact form on a phone"), false);

console.log("review-run: ok");

// A release cut a walk off at page 20 of 40, and it stood there "running" for
// good (26 Dec 2026): its browser is gone after five silent minutes.
{
  const nowMs = Date.parse("2026-12-26T20:00:00Z");
  const ago = (min: number) => new Date(nowMs - min * 60_000);
  const row = { status: "running", mode: "functional", heartbeatAt: ago(6), createdAt: ago(20) };
  const cut = (over: Partial<typeof row> | { heartbeatAt: null }) =>
    reviewWasCutOff({ ...row, ...over }, nowMs, 2 * 60 * 60_000);
  assert.equal(cut({}), true);
  assert.equal(cut({ heartbeatAt: ago(4) }), false, "it waits out a release by itself");
  assert.equal(cut({ status: "paused" }), false);
  assert.equal(cut({ heartbeatAt: null }), false, "it is opening");
  assert.equal(cut({ mode: "full" }), false, "its code part needs no browser");
  assert.equal(cut({ createdAt: ago(121) }), false, "too old to go on");
}

// Loki away for a moment does not end the review; a refusal does, at once.
async function patience() {
  let asked = 0;
  const answers = [
    () => Promise.reject(new Error("refused")),
    () => new Response(null, { status: 502 }),
  ];
  const back = await askPatiently(async () => (answers[asked++] ?? (() => new Response("ok")))(), {
    pauseMs: 1,
  });
  assert.equal(back.status, 200);
  assert.equal(asked, 3);
  asked = 0;
  const refused = await askPatiently(
    async () => {
      asked++;
      return new Response(null, { status: 409 });
    },
    { pauseMs: 1 },
  );
  assert.equal(refused.status, 409);
  assert.equal(asked, 1);
  await assert.rejects(
    askPatiently(() => Promise.reject(new Error("gone")), { patienceMs: 0, pauseMs: 1 }),
    /gone/,
  );
  console.log("review-run: patience ok");
}
patience().catch((error) => {
  console.error(error);
  process.exit(1);
});
