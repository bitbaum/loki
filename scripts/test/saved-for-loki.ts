/**
 * An account with no builder asks for work: it is kept, a person at Loki
 * starts it, and no door calls that an error. Chat and the first build said
 * so already; a task over MCP or from another app came back as a failure, and
 * the words the person wrote were kept nowhere.
 *
 * Run: npx tsx scripts/test/saved-for-loki.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  classifyExecutionFailure,
  EXECUTION_STATUS,
  executionFailureLikes,
} from "../../src/lib/execution-status";
import { deriveMultiDispatchView } from "../../src/lib/dispatch-status";

const LINE = "Saved. A person at Loki starts it. You do not need to do anything.";

async function main() {
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";

  assert.equal(EXECUTION_STATUS["queued-for-loki"].line, LINE);
  // Stored runs keep the wording they were refused with: old and new both read
  // as the same state, for the classifier and for the take-over list's query.
  assert.equal(classifyExecutionFailure(LINE), "queued-for-loki");
  assert.equal(
    classifyExecutionFailure(
      "Loki will start this for you. Your request is saved — you do not need to do anything.",
    ),
    "queued-for-loki",
  );
  const likes = executionFailureLikes(["queued-for-loki"]).map((l) => l.replaceAll("%", ""));
  assert.ok(likes.some((l) => LINE.includes(l)));

  const refusal = { status: 409, body: { error: LINE, code: "queued-for-loki" } };

  const { projectTaskOutcome } = await import("../../src/lib/multi-project-dispatch");
  assert.deepEqual(projectTaskOutcome("bakery", refusal), {
    project: "bakery",
    ok: true,
    mode: "queued",
    message: LINE,
    queuedForLoki: true,
  });
  assert.equal(
    projectTaskOutcome("bakery", { status: 503, body: { error: "x", code: "not-saved" } }).ok,
    false,
    "a request that could not be kept is a failure",
  );

  const { MCP_TOOLS } = await import("../../src/lib/mcp/tools");
  const answer = await MCP_TOOLS.loki_dispatch.run({ project: "bakery", task: "add a menu" }, {
    userId: "u-1",
    services: { dispatch: async () => refusal },
  } as never);
  assert.notEqual(answer.isError, true);
  assert.equal((answer.content[0] as { text: string }).text, `${LINE} Nothing is running yet.`);

  const { formatMultiDispatchReply } = await import("../../src/lib/loki/multi-dispatch");
  const attempts = [
    { projectKey: "bakery", ok: false, queuedForLoki: true, reason: LINE },
    { projectKey: "garage", ok: false, skipped: true, reason: "busy" },
  ];
  const reply = formatMultiDispatchReply(attempts);
  assert.match(reply, /A person at Loki starts it[\s\S]*- bakery\n[\s\S]*Skipped:\*\*\n- garage/);
  assert.equal(deriveMultiDispatchView(attempts.slice(0, 1)).tone, "neutral");

  const { queuedBuildTitle } = await import("../../src/lib/kickoff/queued-for-loki");
  assert.equal(queuedBuildTitle(["bakery"]), "bakery is waiting for Loki to start it");
  assert.match(queuedBuildTitle(["bakery", "garage"]), /^bakery, garage are waiting/);

  // The doors that keep nothing must not borrow the sentence.
  const { decideQueuedExecution, executionAccessErrorBody } =
    await import("../../src/lib/execution-access");
  const access = {
    userId: "u-1",
    cloudBuilderAllowed: false,
    presence: { cloud: false, local: false, any: false },
  };
  for (const requestedChannel of [null, "cloud"] as const) {
    const refused = decideQueuedExecution(access, { requestedChannel });
    assert.ok(!refused.ok);
    const said = executionAccessErrorBody(refused).error;
    assert.match(said, /did not go through/);
    assert.equal(classifyExecutionFailure(said), null, "read as saved work");
  }

  // A co-developer's request on a project somebody else owns is in the
  // operator's list too, and the take-over sends that request, not a first build.
  const list = readFileSync("src/db/queries/queued-builds.ts", "utf8");
  assert.doesNotMatch(list, /eq\(userProjects\.userId, orchestrationRuns\.userId\)/);
  const take = readFileSync("src/lib/kickoff/take-over.ts", "utf8");
  assert.match(take, /const asked = \(await listQueuedBuilds\(\)\)\.find/);

  // "Saved" is said only after the words were kept.
  const core = readFileSync("src/lib/inject-core.ts", "utf8");
  const failure = core.slice(core.indexOf("if (!result.ok) {"));
  assert.ok(
    failure.indexOf("saveForLoki(userId, outcome)") <
      failure.indexOf("recordInjectFailure(userId, result, outcome)"),
  );
  console.log("saved for Loki: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
