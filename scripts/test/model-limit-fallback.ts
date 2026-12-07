/**
 * DLE-27: the owner default is Sonnet, and a refusal at a model's usage limit
 * is either named to the caller (model asked for) or sent again once on Sonnet.
 */
import assert from "node:assert/strict";
import {
  CLAUDE_FAILOVER_AGENT,
  CLAUDE_LIMIT_CODE,
  claudeLimitScope,
  claudeModelFamily,
  decideModelLimit,
  failoverBanner,
  MODEL_LIMIT_CODE,
} from "../../src/lib/model-limit-fallback";
import { rankProviders } from "../../src/lib/provider-switch";
import { authOf, PROVIDERS } from "../../src/lib/agents/provider-inventory";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

const SAID = (line: string) => `${LIMIT} The agent said: "${line}"`;

check("claudeLimitScope tells one model's cap from Claude's shared limit", () => {
  assert.deepEqual(
    claudeLimitScope(
      SAID(
        "You've reached your Fable limit. Run /usage-credits to continue or switch models with /model.",
      ),
    ),
    { scope: "model", family: "fable" },
  );
  assert.equal(
    claudeLimitScope(SAID("Claude usage limit reached. Your limit will reset at 9am.")).scope,
    "claude",
  );
  assert.equal(claudeLimitScope(SAID("5-hour limit reached ∙ resets 3pm")).scope, "claude");
  assert.equal(claudeLimitScope(SAID("You've hit your limit · resets 7pm")).scope, "claude");
  assert.equal(
    claudeLimitScope(SAID("You've reached your Sonnet limit.")).scope,
    "claude",
    "Sonnet's limit is the shared one",
  );
  assert.equal(claudeLimitScope(LIMIT).scope, "unknown", "an older runner passes no words");
});

check("per-model cap with Claude still usable -> Sonnet (the agent's words)", () => {
  const d = decideModelLimit(SAID("You've reached your Fable limit."), {
    adapter: "claude",
    payload: { model: "fable", modelSource: "owner-default" },
  });
  assert.equal(d.kind, "fallback");
  assert.ok(d.kind === "fallback" && d.to === "sonnet");
});

check("Claude's whole limit -> Codex, loudly, never another Claude model", () => {
  for (const model of ["fable", "opus", "sonnet"]) {
    const d = decideModelLimit(SAID("Claude usage limit reached. Your limit will reset at 9am."), {
      adapter: "claude",
      payload: { model, modelSource: "owner-default" },
    });
    assert.equal(d.kind, "failover", model);
    assert.ok(
      d.kind === "failover" && d.to === "codex" && /moved the same request to Codex/.test(d.reason),
    );
  }
  assert.equal(CLAUDE_FAILOVER_AGENT, "codex", "never Grok");
  // No words, already on Sonnet (the default): Sonnet out IS Claude out.
  const sonnet = decideModelLimit(LIMIT, {
    adapter: "claude",
    payload: { model: "sonnet", modelSource: "owner-default" },
  });
  assert.equal(sonnet.kind, "failover");
  // No words, Fable refused, then the Sonnet second attempt refused: step three is Codex.
  const second = decideModelLimit(LIMIT, {
    adapter: "claude",
    payload: { model: "sonnet", modelSource: "fallback", modelFallbackFrom: "fable" },
  });
  assert.equal(second.kind, "failover");
  assert.ok(second.kind === "failover" && /Fable had already hit its limit/.test(second.evidence));
  // The banner Codex reads says the switch and why.
  assert.match(
    failoverBanner("Claude said its usage limit is reached"),
    /moved from Claude Code to Codex/,
  );
});

check("asked-for models are refused, never switched; the refusal names the limit", () => {
  const whole = decideModelLimit(SAID("Claude usage limit reached."), {
    adapter: "claude",
    payload: { model: "sonnet", modelSource: "asked" },
  });
  assert.ok(
    whole.kind === "refuse" && whole.scope === "claude" && /adapter "codex"/.test(whole.reason),
  );
});

check(
  "decideModelLimit: never twice, never for other agents, unknown models or other errors",
  () => {
    const run = (payload: Record<string, string>, adapter = "claude") => ({ adapter, payload });
    assert.equal(
      decideModelLimit(LIMIT, run({ model: "sonnet", providerFailoverTo: "codex" })).kind,
      "none",
    );
    assert.equal(decideModelLimit(LIMIT, run({ model: "opus" }, "codex")).kind, "none");
    assert.equal(decideModelLimit(LIMIT, run({})).kind, "none");
    assert.equal(decideModelLimit("workspace missing", run({ model: "opus" })).kind, "none");
    assert.equal(decideModelLimit(undefined, run({ model: "opus" })).kind, "none");
    assert.equal(decideModelLimit(LIMIT, null).kind, "none");
  },
);

check("Codex installed but signed out reads as 'not signed in', not 'not installed'", () => {
  const opts = rankProviders({
    current: "claude",
    installed: ["claude"],
    inventory: {
      codex: {
        installed: true,
        auth: "none",
        nextAction: "sign in as the runner's user on the cloud runner",
      },
      gemini: { installed: false, auth: "none" },
    },
    where: "the cloud runner",
  });
  const codex = opts.find((o) => o.id === "codex")!;
  assert.equal(codex.usable, false);
  assert.equal(codex.block, "not-signed-in");
  assert.match(codex.reason ?? "", /installed on the cloud runner but not signed in/);
  assert.equal(opts.find((o) => o.id === "gemini")!.block, "not-installed");
  // Listed as installed (signed in): usable.
  assert.equal(
    rankProviders({ current: "claude", installed: ["claude", "codex"] }).find(
      (o) => o.id === "codex",
    )!.usable,
    true,
  );
});

check("Codex's sign-in is found under $CODEX_HOME too", () => {
  const spec = PROVIDERS.find((p) => p.id === "codex")!;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "codex-home-"));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), "codex-alt-"));
  assert.equal(authOf(spec, {}, home).auth, "none");
  fs.writeFileSync(path.join(codexHome, "auth.json"), "{}");
  assert.equal(authOf(spec, { CODEX_HOME: codexHome }, home).auth, "login");
  fs.mkdirSync(path.join(home, ".codex"));
  fs.writeFileSync(path.join(home, ".codex", "auth.json"), "{}");
  assert.equal(authOf(spec, {}, home).via, "~/.codex/auth.json");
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
  const moved = verdictFromRun(
    {
      finishedAt: new Date(),
      outcome: "error",
      payload: { providerFailoverTo: "codex", providerFailoverRunId: "r3" },
    },
    null,
  );
  assert.equal(moved?.body.verdict, "failover");
  assert.equal(moved?.body.code, CLAUDE_LIMIT_CODE);
  assert.equal(
    verdictFromRun(
      { finishedAt: new Date(), outcome: "error", payload: { providerFailoverTo: "codex" } },
      null,
    ),
    null,
    "the Codex run is not sent yet: keep waiting",
  );
});

console.log(`${n}/${n} model-limit-fallback cases passed`);
