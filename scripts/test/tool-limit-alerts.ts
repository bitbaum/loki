/**
 * Loki says by itself that an AI tool ran out, or will before its reset (R92):
 * once per limit, on whichever machine it is read, and never for a tool that
 * is off or a limit of a few hours that merely runs low.
 *
 * Run: npx tsx scripts/test/tool-limit-alerts.ts
 */
import assert from "node:assert/strict";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { planToolLimitAlerts, toolLimitNotices } from "@/lib/tool-limit-alerts";

const NOW = Date.parse("2026-12-22T12:00:00Z");
const RESET = "2026-12-26T22:20:00.000Z";
const tool = (used: number, over: Partial<ProviderInventoryEntry> = {}, minutes = 10_080) =>
  ({
    id: "codex",
    label: "Codex",
    installed: true,
    probe: null,
    limits: {
      windows: [{ used, minutes, resetsAt: RESET }],
      readAt: "2026-12-22T11:00:00.000Z",
      source: "Codex's own session log",
    },
    ...over,
  }) as unknown as ProviderInventoryEntry;
const notices = (entry: ProviderInventoryEntry, turnedOn = ["codex"]) =>
  toolLimitNotices({
    inventory: [entry],
    turnedOn,
    nameOf: () => "Codex",
    now: NOW,
    timeZone: "Europe/Zurich",
  });

const read = (used: number, minutes = 10_080, readAt = "2026-12-22T11:55:00.000Z") =>
  tool(used, { limits: { ...tool(used, {}, minutes).limits!, readAt } });
const [short] = notices(read(0.85));
assert.equal(short?.kind, "short");
assert.match(short!.line, /15% of its limit left until Sat/);

// R905: at a tenth, and at the last twentieth, with the reset.
const [low] = notices(read(0.9));
assert.equal(low?.title, "Codex has 10% of its weekly limit left");
assert.match(low!.line, /save what is open.*starts again Sat/);
const [kept] = notices(read(0.95));
assert.equal(kept?.title, "Codex is nearly out: 5% of its weekly limit is left");
assert.match(kept!.line, /starts nothing new on it by itself/);
assert.equal(notices(read(0.97)).length, 1, "straight to the last part: that one only");
const [afternoon] = notices(read(0.96, 300));
assert.deepEqual([afternoon!.kind, afternoon!.quiet], ["kept", true], "a few hours: no push");
assert.equal(notices(tool(0.96))[0]?.kind, "short", "an hour old: not what is left now");
const refused = { ok: false, at: "2026-12-22T11:59:00.000Z", detail: "429 too many requests" };
for (const n of notices(tool(0, { limits: null, probe: refused } as never)))
  assert.doesNotMatch(`${n.title} ${n.line}`, /%/, "no share is made up from a refusal");
const [out] = notices(tool(1));
assert.equal(out?.title, "Codex has run out of its limit");
assert.match(out!.line, /It is back Sat.* 26 Dec.*23:20/);

assert.deepEqual(notices(tool(0.3)), [], "it lasts");
assert.deepEqual(notices(tool(1), []), [], "turned off");
assert.deepEqual(notices(tool(1, { installed: false })), [], "not there");
assert.deepEqual(notices(read(0.85, 300)), [], "a five-hour limit running low is no news");
const answered = { ok: true, at: "2026-12-22T11:30:00.000Z", detail: "ok" };
assert.deepEqual(notices(tool(1, { probe: answered })), [], "it answered since");

const row = (id: string, episode: string, machine: string, dismissed = false) => ({
  id,
  dismissed,
  metadata: { episode, machine },
});
const plan = (before: ReturnType<typeof row>[], machine = "cloud") =>
  planToolLimitAlerts({ notices: [out!], machine, before });
assert.equal(plan([]).raise.length, 1);
assert.deepEqual(plan([row("a", out!.episode, "cloud")]), { raise: [], close: [] }, "said once");
assert.equal(plan([row("a", out!.episode, "cloud", true)]).raise.length, 0, "closed by hand");
assert.equal(plan([row("a", out!.episode, "local")]).raise.length, 0, "said on another machine");
assert.deepEqual(
  plan([row("a", short!.episode, "cloud"), row("b", short!.episode, "local")]),
  { raise: [out!], close: ["a"] },
  "running short is over once it is out; the other machine speaks for itself",
);
assert.deepEqual(
  planToolLimitAlerts({
    notices: [],
    machine: "cloud",
    before: [row("a", out!.episode, "cloud"), row("b", out!.episode, "cloud", true)],
  }),
  { raise: [], close: ["a"] },
  "it is back",
);
const step = (n: typeof low, before: ReturnType<typeof row>[]) =>
  planToolLimitAlerts({ notices: [n!], machine: "cloud", before }).raise.length;
assert.equal(step(kept, [row("a", low!.episode, "cloud")]), 1, "each step once");
assert.equal(step(kept, [row("a", kept!.episode, "cloud", true)]), 0);
assert.equal(step(low, [row("a", kept!.episode, "local")]), 0, "never backwards");
console.log("tool-limit-alerts: ok");
