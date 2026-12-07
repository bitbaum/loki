/**
 * DLE-27: the owner default is Sonnet, and a refusal at a model's usage limit
 * is either named to the caller (model asked for) or sent again once on Sonnet.
 */
import assert from "node:assert/strict";
import {
  claudeModelFamily,
  decideModelLimit,
  MODEL_LIMIT_CODE,
} from "../../src/lib/model-limit-fallback";
import { ownerDefaultClaudeModel, chooseSessionModel } from "../../src/lib/session-model";
import { verdictFromRun } from "../../src/lib/dispatch-verdict";

let n = 0;
const check = (name: string, fn: () => void) => {
  try {
    fn();
    n++;
  } catch (e) {
    console.error(`FAIL ${name}`);
    throw e;
  }
};

const LIMIT =
  "claude cannot generate because its usage limit is exhausted. Switch this project to a provider with available capacity, then Retry.";

check("claudeModelFamily reads aliases and full ids", () => {
  assert.equal(claudeModelFamily("fable"), "fable");
  assert.equal(claudeModelFamily("opus[1m]"), "opus");
  assert.equal(claudeModelFamily("claude-opus-5-5"), "opus");
  assert.equal(claudeModelFamily("claude-sonnet-4-5-20250929"), "sonnet");
  assert.equal(claudeModelFamily("gpt-5"), null);
  assert.equal(claudeModelFamily("autopus"), null);
  assert.equal(claudeModelFamily(undefined), null);
});

check("ownerDefaultClaudeModel: Sonnet, unless the env says otherwise", () => {
  assert.equal(ownerDefaultClaudeModel(["fable", "opus", "sonnet"], undefined), "sonnet");
  assert.equal(ownerDefaultClaudeModel(["fable", "opus", "sonnet"], ""), "sonnet");
  assert.equal(ownerDefaultClaudeModel(["fable", "opus", "sonnet"], "opus"), "opus");
  assert.equal(ownerDefaultClaudeModel(["fable", "opus", "sonnet"], "strongest"), "fable");
  assert.equal(ownerDefaultClaudeModel([], "strongest"), "opus");
  assert.equal(ownerDefaultClaudeModel(["opus"], "opus; rm -rf /"), "sonnet");
});

check("an owner inject nobody pinned starts on Sonnet; a named model still wins", () => {
  const cli = ["fable", "opus", "sonnet"];
  assert.deepEqual(chooseSessionModel({ adapter: "claude", isOwner: true, cliModels: cli }), {
    model: "sonnet",
    source: "owner-default",
  });
  assert.deepEqual(
    chooseSessionModel({ adapter: "claude", asked: "opus", isOwner: true, cliModels: cli }),
    { model: "opus", source: "asked" },
  );
  assert.equal(
    chooseSessionModel({ adapter: "claude", isOwner: false, cliModels: cli }).model,
    undefined,
    "anyone else keeps the CLI's default",
  );
});

check("decideModelLimit: an asked-for model at its limit is refused, with the way on", () => {
  const d = decideModelLimit(LIMIT, {
    adapter: "claude",
    payload: { model: "opus", modelSource: "asked" },
  });
  assert.equal(d.kind, "refuse");
  assert.ok(d.kind === "refuse" && /Opus usage limit/.test(d.reason) && /sonnet/.test(d.reason));
});

check("decideModelLimit: an unasked Fable/Opus is sent again once on Sonnet", () => {
  for (const source of ["owner-default", "project", "cli-default", undefined]) {
    const d = decideModelLimit(LIMIT, {
      adapter: "claude",
      payload: { model: "fable", modelSource: source },
    });
    assert.equal(d.kind, "fallback", String(source));
    assert.ok(
      d.kind === "fallback" && d.to === "sonnet" && /sent the same request again/.test(d.reason),
    );
  }
});

check("decideModelLimit: never twice, never for Sonnet/Haiku, other agents or other errors", () => {
  const run = (payload: Record<string, string>, adapter = "claude") => ({ adapter, payload });
  assert.equal(
    decideModelLimit(LIMIT, run({ model: "fable", modelFallbackFrom: "fable" })).kind,
    "none",
  );
  assert.equal(decideModelLimit(LIMIT, run({ model: "sonnet" })).kind, "none");
  assert.equal(decideModelLimit(LIMIT, run({ model: "haiku", modelSource: "asked" })).kind, "none");
  assert.equal(decideModelLimit(LIMIT, run({ model: "opus" }, "codex")).kind, "none");
  assert.equal(decideModelLimit(LIMIT, run({})).kind, "none");
  assert.equal(decideModelLimit("workspace missing", run({ model: "opus" })).kind, "none");
  assert.equal(decideModelLimit(undefined, run({ model: "opus" })).kind, "none");
  assert.equal(decideModelLimit(LIMIT, null).kind, "none");
});

check("verdictFromRun: refused, fallback and not-yet-settled", () => {
  const refused = verdictFromRun(
    { finishedAt: new Date(), outcome: "error", payload: { error: "Dispatch failed: x" } },
    null,
  );
  assert.equal(refused?.refused, true);
  assert.equal(refused?.body.error, "Dispatch failed: x");
  // Second run not sent yet: keep waiting.
  assert.equal(
    verdictFromRun(
      { finishedAt: new Date(), outcome: "error", payload: { modelFallbackTo: "sonnet" } },
      null,
    ),
    null,
  );
  const fb = verdictFromRun(
    {
      finishedAt: new Date(),
      outcome: "error",
      payload: { modelFallbackTo: "sonnet", modelFallbackRunId: "r2" },
    },
    null,
  );
  assert.equal(fb?.refused, false);
  assert.equal(fb?.body.verdict, "fallback");
  assert.equal(fb?.body.code, MODEL_LIMIT_CODE);
  const failed = verdictFromRun(
    {
      finishedAt: new Date(),
      outcome: "error",
      payload: { error: "limit", modelFallbackTo: "sonnet", modelFallbackError: "no lane" },
    },
    null,
  );
  assert.equal(failed?.refused, true);
  assert.equal(verdictFromRun({ state: "running", payload: {} }, null), null);
});

console.log(`${n}/${n} model-limit-fallback cases passed`);
