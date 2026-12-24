// Auto mode's router (src/lib/auto-mode/router.ts, redesign PRD 7.10). The
// tests are the PRD's list: never a tool or model reported out; never a tool
// the owner ruled out; one only with a recorded yes; no billed candidate
// without the yes; unknown quota is never plenty; the same input gives the
// same choice and reason; no flapping; a design item and a mechanical item get
// different choices on the same quotas; evidence under five results does not
// move the score.
// Run: npx tsx scripts/test/auto-mode-router.ts
import assert from "node:assert/strict";
import {
  AUTO_MODE,
  chooseForItem,
  readQuota,
  type Candidate,
  type OwnerRules,
  type QuotaReading,
  type RouterInput,
} from "@/lib/auto-mode/router";

const H = 3_600_000;
const now = Date.UTC(2026, 11, 10, 7, 0, 0);
const quota = (over: Partial<QuotaReading> = {}): QuotaReading => ({
  remaining: 0.6,
  resetsAt: now + 4 * 24 * H,
  out: false,
  source: "status line",
  readAt: now - 10 * 60_000,
  ...over,
});
const cand = (over: Partial<Candidate>): Candidate => ({
  aiTool: "Claude Code",
  lab: "Anthropic",
  model: "Fable",
  effort: "high",
  machine: "Loki Cloud",
  installed: true,
  signedIn: true,
  paidBy: "subscription",
  quota: quota(),
  contextWindow: null,
  strength: 1,
  ...over,
});
const rules: OwnerRules = {
  neverTools: ["Cursor"],
  needsYes: { Grok: false },
  paidUsageAllowed: false,
  reserve: {},
};
const fable = cand({});
const fableMedium = cand({ effort: "medium" });
const sonnet = cand({ model: "Sonnet", effort: "medium", strength: 0.5 });
const haiku = cand({ model: "Haiku", effort: "medium", strength: 0.25 });
const codex = cand({ aiTool: "Codex", lab: "OpenAI", model: "gpt", strength: 0.9 });
const base: RouterInput = {
  itemId: "R12",
  workClass: "design",
  candidates: [fable, fableMedium, sonnet, haiku, codex],
  rules,
  evidence: [],
  contextTokens: 50_000,
  current: null,
  writtenBy: null,
  now,
};
const chosen = (input: RouterInput) => {
  const d = chooseForItem(input);
  return d.chosen ? `${d.chosen.aiTool} ${d.chosen.model} ${d.chosen.effort}` : null;
};
const why = (input: RouterInput, model: string, aiTool = "Claude Code") =>
  chooseForItem(input).considered.find(
    (c) => c.candidate.model === model && c.candidate.aiTool === aiTool,
  )?.excluded;

// ── The last of a limit is kept (R905) ──────────────────────────────────────
const nearly = quota({ remaining: 0.05 });
const lastBit = { ...base, candidates: [cand({ quota: nearly }), codex] };
assert.match(why(lastBit, "Fable") ?? "", /kept to finish and save/);
assert.equal(chosen(lastBit), "Codex gpt high");
assert.equal(
  why({ ...lastBit, candidates: [cand({ quota: quota({ remaining: 0.06 }) })] }, "Fable"),
  null,
);
assert.equal(why({ ...lastBit, current: fable }, "Fable"), null, "running work goes on");
const allLow = chooseForItem({ ...base, candidates: [cand({ quota: nearly })] });
assert.equal(allLow.earliestReset, nearly.resetsAt, "it says when it is back");

// ── Reading quota ───────────────────────────────────────────────────────────
assert.equal(readQuota(null, now).state, "unknown");
assert.equal(readQuota(quota(), now).state, "known");
assert.match(readQuota(quota(), now).says, /^60% left · status line, read 06:50$/);
assert.equal(readQuota(quota({ readAt: now - 7 * H }), now).state, "unknown", "stale is unknown");
assert.equal(readQuota(quota({ remaining: null }), now).state, "unknown");
assert.equal(readQuota(quota({ out: true }), now).state, "out");
assert.equal(readQuota(quota({ remaining: 0 }), now).state, "out");
// Reported out, and the reset has passed since: unknown again, not out for ever and not full.
assert.equal(readQuota(quota({ out: true, resetsAt: now - H }), now).state, "unknown");
// Unknown never reads as full.
for (const q of [null, quota({ readAt: now - 7 * H }), quota({ remaining: null })]) {
  const r = readQuota(q, now);
  assert.equal(r.remaining, null);
  assert.ok(!/100%|full/.test(r.says));
}

// ── Hard filters ────────────────────────────────────────────────────────────
// Codex out until 14 Dec at the 07:00 reading: never chosen, whatever else.
{
  const out = cand({
    aiTool: "Codex",
    lab: "OpenAI",
    model: "gpt",
    quota: quota({ out: true, resetsAt: Date.UTC(2026, 11, 14, 7) }),
  });
  const d = chooseForItem({ ...base, candidates: [out, haiku] });
  assert.equal(d.chosen?.model, "Haiku", "a weak model with quota beats a strong one that is out");
  assert.equal(why({ ...base, candidates: [out, haiku] }, "gpt", "Codex"), "out of quota");
}
// Never Cursor; Grok only with a recorded yes.
{
  const cursor = cand({ aiTool: "Cursor", lab: "Anysphere", model: "auto" });
  const grok = cand({ aiTool: "Grok", lab: "xAI", model: "grok" });
  const input = { ...base, candidates: [cursor, grok, haiku] };
  assert.equal(chosen(input), "Claude Code Haiku medium");
  assert.match(why(input, "auto", "Cursor") ?? "", /never used/);
  assert.match(why(input, "grok", "Grok") ?? "", /recorded yes/);
  assert.equal(
    chosen({
      ...input,
      candidates: [grok],
      rules: { ...rules, needsYes: { Grok: true } },
    }),
    "Grok grok high",
  );
}
// Nothing that bills without the yes.
{
  const key = cand({ aiTool: "Gemini", lab: "Google", model: "gemini", paidBy: "own_key" });
  const credit = cand({ model: "Opus", paidBy: "loki_credit" });
  const input = { ...base, candidates: [key, credit, haiku] };
  assert.equal(chosen(input), "Claude Code Haiku medium");
  assert.match(why(input, "gemini", "Gemini") ?? "", /bills/);
  assert.match(why(input, "Opus") ?? "", /bills/);
  // With the yes it is allowed, and a subscription with room still wins on cost.
  const allowed = {
    ...base,
    candidates: [credit, fable],
    rules: { ...rules, paidUsageAllowed: true },
  };
  assert.equal(chosen(allowed), "Claude Code Fable high");
}
// Not installed, not signed in, context too large.
assert.equal(
  why({ ...base, candidates: [cand({ installed: false })] }, "Fable"),
  "not installed on this machine",
);
assert.equal(
  why({ ...base, candidates: [cand({ signedIn: false })] }, "Fable"),
  "not signed in on this machine",
);
assert.match(
  why({ ...base, candidates: [cand({ contextWindow: 10_000 })] }, "Fable") ?? "",
  /does not fit/,
);
// A window that is not verified does not exclude.
assert.equal(why({ ...base, candidates: [cand({ contextWindow: null })] }, "Fable"), null);

// ── Scoring ─────────────────────────────────────────────────────────────────
// A design item and a mechanical item get different choices on the same quotas.
assert.equal(chosen(base), "Claude Code Fable high");
const mechanical = chosen({ ...base, workClass: "mechanical" });
assert.notEqual(mechanical, "Claude Code Fable high");
assert.equal(mechanical, "Claude Code Haiku medium");
// Unknown quota is never treated as plenty: with everything else equal, the
// known reading wins.
{
  const known = cand({ machine: "Loki Cloud", quota: quota({ remaining: 0.5 }) });
  const unknown = cand({ machine: "g-latitudee7470", quota: null });
  const d = chooseForItem({ ...base, candidates: [unknown, known] });
  assert.equal(d.chosen?.machine, "Loki Cloud");
  const u = d.considered.find((c) => c.candidate.machine === "g-latitudee7470");
  assert.ok((u?.parts?.quota ?? 1) < 0.5);
  assert.match(u?.quotaSays ?? "", /unknown/);
}
// Evidence under five results does not move the score; from five it does.
{
  const few = chooseForItem({
    ...base,
    evidence: [
      {
        aiTool: "Claude Code",
        model: "Fable",
        effort: "high",
        workClass: "design",
        results: 4,
        passed: 0,
      },
    ],
  });
  const none = chooseForItem(base);
  const scoreOf = (d: typeof few) => d.considered.find((c) => c.candidate === fable)?.score;
  assert.equal(scoreOf(few), scoreOf(none));
  assert.equal(few.considered.find((c) => c.candidate === fable)?.parts?.quality, null);
  assert.match(few.reason, /no evidence yet/);
  const enough = chooseForItem({
    ...base,
    evidence: [
      {
        aiTool: "Claude Code",
        model: "Fable",
        effort: "high",
        workClass: "design",
        results: 5,
        passed: 0,
      },
    ],
  });
  assert.ok((scoreOf(enough) ?? 1) < (scoreOf(none) ?? 0));
  // Evidence for another class of work is not evidence for this one.
  const other = chooseForItem({
    ...base,
    evidence: [
      {
        aiTool: "Claude Code",
        model: "Fable",
        effort: "high",
        workClass: "mechanical",
        results: 9,
        passed: 0,
      },
    ],
  });
  assert.equal(scoreOf(other), scoreOf(none));
}
// A review prefers a model other than the one that wrote the change.
{
  const opus = cand({ model: "Opus", strength: 0.75 });
  const twin = cand({ model: "Sonnet2", strength: 0.75 });
  const d = chooseForItem({
    ...base,
    workClass: "review",
    candidates: [opus, twin],
    writtenBy: "Opus",
  });
  assert.equal(d.chosen?.model, "Sonnet2");
}
// The owner's reserve is kept: the default is none.
assert.equal(
  AUTO_MODE.weights.fit +
    AUTO_MODE.weights.quality +
    AUTO_MODE.weights.quota +
    AUTO_MODE.weights.cost +
    AUTO_MODE.weights.independence +
    AUTO_MODE.weights.stay,
  1,
);

// ── Do not flap ─────────────────────────────────────────────────────────────
{
  // Two near-equal choices: the running one stays.
  const a = cand({ machine: "Loki Cloud" });
  const b = cand({ machine: "g-latitudee7470", quota: quota({ remaining: 0.65 }) });
  const fresh = chooseForItem({ ...base, candidates: [a, b] });
  assert.equal(fresh.chosen?.machine, "g-latitudee7470");
  const running = chooseForItem({
    ...base,
    candidates: [a, b],
    current: { aiTool: "Claude Code", model: "Fable", effort: "high", machine: "Loki Cloud" },
  });
  assert.equal(
    running.chosen?.machine,
    "Loki Cloud",
    "a small advantage does not move a running item",
  );
  assert.equal(running.switched, false);
  // The running choice goes out: it moves at once.
  const gone = chooseForItem({
    ...base,
    candidates: [cand({ machine: "Loki Cloud", quota: quota({ out: true }) }), b],
    current: { aiTool: "Claude Code", model: "Fable", effort: "high", machine: "Loki Cloud" },
  });
  assert.equal(gone.chosen?.machine, "g-latitudee7470");
  assert.equal(gone.switched, true);
}

// ── Deterministic, and written down ─────────────────────────────────────────
assert.deepEqual(chooseForItem(base), chooseForItem(base));
assert.deepEqual(
  chooseForItem({ ...base, candidates: [...base.candidates].reverse() }).chosen,
  chooseForItem(base).chosen,
  "the order candidates arrive in does not change the choice",
);
{
  const d = chooseForItem(base);
  assert.equal(
    d.reason,
    "Claude Code · Fable · high on Loki Cloud: design item, 60% left · status line, read 06:50, no evidence yet",
  );
  assert.equal(d.considered.length, base.candidates.length, "every alternative is recorded");
  for (const c of d.considered) assert.ok(c.excluded !== null || c.score !== null);
  assert.ok(!/engine|your computer/i.test(JSON.stringify(d)));
}

// ── Nothing allowed and with quota ──────────────────────────────────────────
{
  const thu = Date.UTC(2026, 11, 10, 7) + 24 * H;
  const d = chooseForItem({
    ...base,
    candidates: [
      cand({ quota: quota({ out: true, resetsAt: thu + 48 * H }) }),
      cand({ aiTool: "Codex", model: "gpt", quota: quota({ out: true, resetsAt: thu }) }),
      cand({ aiTool: "Cursor", model: "auto" }),
    ],
  });
  assert.equal(d.chosen, null);
  assert.equal(d.earliestReset, thu);
  assert.equal(d.reason, "Paused: every allowed AI tool is out · earliest reset 2026-12-11T07:00Z");
  const none = chooseForItem({ ...base, candidates: [cand({ aiTool: "Cursor" })] });
  assert.equal(none.earliestReset, null);
  assert.match(none.reason, /none reports a reset time/);
}

console.log("auto-mode-router: ok");
