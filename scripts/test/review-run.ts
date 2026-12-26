/**
 * A site review starts on the runner, never in an AI session (R134 item 1a).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PENDING_COMMAND_TYPES,
  FLEET_RUNNER_COMMAND_TYPES,
} from "../../src/lib/pending-command-contract";
import { reviewWaitReason } from "../../src/lib/inspection/wait-reason";
import { isTestFixtureText } from "../../src/lib/test-fixture";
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
