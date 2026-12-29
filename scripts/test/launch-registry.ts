/**
 * New session registry and state mapping.
 *
 * Run: npx tsx scripts/test/launch-registry.ts
 */
import { readFileSync } from "fs";
import { join } from "path";
import { PROVIDERS, sessionToolSpecs } from "@/lib/agents/provider-specs";
import { LAUNCH_TOOLS, pickLaunchTool, AUTO_MODEL_LABEL } from "@/lib/agents/launch-registry";
import { launchToolState, launchToolsForMachine } from "@/lib/agents/launch-tool-state";
import { buildLaunchMachine } from "@/lib/agents/launch-options";
import { recommendLaunch } from "@/lib/agents/launch-recommend";
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";
import { parkedNote, parkedWords } from "@/lib/agents/turned-off";

const DEFAULT_ON = aiToolsFromSettings({});

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

const ROOT = join(import.meta.dirname, "../..");

function entry(partial: Partial<ProviderInventoryEntry> & { id: string }): ProviderInventoryEntry {
  return {
    label: partial.id,
    kind: "cli",
    installed: true,
    path: `/usr/bin/${partial.id}`,
    version: "1",
    auth: "login",
    authVia: "status",
    probe: { ok: true, at: "2026-12-21T12:00:00.000Z", detail: "PONG" },
    healthy: true,
    nextAction: null,
    ...partial,
  };
}

console.log("launch-registry:");

check("session tools come from PROVIDERS, including Gemini and Grok", () => {
  const ids = LAUNCH_TOOLS.map((t) => t.id);
  assert(ids.includes("gemini"), "Gemini missing from registry");
  assert(ids.includes("grok"), "Grok missing from registry");
  assert(
    ids.join() ===
      sessionToolSpecs()
        .map((s) => s.id)
        .join(),
    `registry ${ids.join()} != session specs`,
  );
  for (const tool of LAUNCH_TOOLS) {
    const spec = PROVIDERS.find((p) => p.id === tool.id);
    assert(Boolean(spec), `${tool.id} is not in PROVIDERS`);
    assert(tool.command === (spec!.bins[0] ?? spec!.id), `${tool.id} command drifted`);
    assert(tool.install === spec!.install, `${tool.id} install drifted`);
  }
});

check("Grok is last and marked last resort", () => {
  assert(LAUNCH_TOOLS.at(-1)?.id === "grok", "Grok is not last");
  assert(LAUNCH_TOOLS.at(-1)?.lastResort === true, "Grok is not last resort");
});

check("Grok is never preselected", () => {
  const onlyGrok = pickLaunchTool(
    [
      { id: "claude", startable: false },
      { id: "grok", startable: true, lastResort: true },
    ],
    "grok",
  );
  assert(onlyGrok === "", `expected no auto pick, got ${onlyGrok}`);
  const withClaude = pickLaunchTool(
    [
      { id: "claude", startable: true },
      { id: "grok", startable: true, lastResort: true },
    ],
    "grok",
  );
  assert(withClaude === "claude", `preferred Grok must not win, got ${withClaude}`);
});

check("unreadable model list shows the reason and invents nothing", () => {
  const spec = LAUNCH_TOOLS.find((t) => t.id === "cursor")!;
  const view = launchToolState({
    spec,
    entry: entry({ id: "cursor", models: undefined }),
    reported: true,
    turnedOn: ["cursor"],
    machineOnline: true,
  });
  assert(view.models.length === 0, "invented models");
  assert(
    Boolean(view.modelsUnavailable?.includes("did not report a model list")),
    `reason: ${view.modelsUnavailable}`,
  );
});

check("dialog source has no hardcoded tool or model list", () => {
  const src = readFileSync(join(ROOT, "src/components/terminal/TerminalLaunch.tsx"), "utf8");
  for (const needle of [
    '["claude"',
    "['claude'",
    '"sonnet"',
    '"opus"',
    '"haiku"',
    "modelSuggestions",
  ]) {
    assert(!src.includes(needle), `TerminalLaunch still contains ${needle}`);
  }
  assert(src.includes("launch-options"), "dialog does not read launch-options");
  assert(
    src.includes("LAUNCH") ||
      src.includes("launchTool") ||
      src.includes("/api/terminal/launch-options"),
    "dialog has no registry/API source",
  );
  assert(AUTO_MODEL_LABEL.startsWith("Auto:"), "Auto label missing");
});

check("every known session tool appears with a state", () => {
  const tools = launchToolsForMachine({
    inventory: [
      entry({ id: "claude" }),
      entry({ id: "codex", auth: "none", probe: null, healthy: false }),
      entry({
        id: "gemini",
        installed: false,
        path: null,
        auth: "none",
        probe: null,
        healthy: false,
      }),
      entry({
        id: "cursor",
        probe: {
          ok: false,
          at: "2026-12-21T10:00:00.000Z",
          detail: "rate limit reset at 2026-12-21T18:00:00.000Z",
        },
        healthy: false,
      }),
    ],
    turnedOn: DEFAULT_ON,
    machineOnline: true,
  });
  const byId = Object.fromEntries(tools.map((t) => [t.id, t]));
  assert(tools.length === LAUNCH_TOOLS.length, "a tool was hidden");
  assert(byId.claude?.state === "ready", `claude ${byId.claude?.state}`);
  assert(byId.codex?.state === "not_signed_in", `codex ${byId.codex?.state}`);
  assert(byId.gemini?.state === "not_installed", `gemini ${byId.gemini?.state}`);
  assert(byId.gemini?.label === "Antigravity", `gemini label ${byId.gemini?.label}`);
  assert(byId.cursor?.state === "turned_off", `cursor ${byId.cursor?.state}`);
  assert(byId.grok?.state === "turned_off", `grok ${byId.grok?.state}`);
});

check("quota uses the reset time from the probe", () => {
  const spec = LAUNCH_TOOLS.find((t) => t.id === "claude")!;
  const view = launchToolState({
    spec,
    entry: entry({
      id: "claude",
      probe: {
        ok: false,
        at: "2026-12-21T12:00:00.000Z",
        detail: "You've hit your weekly limit · resets Dec 24, 6am (UTC)",
      },
      healthy: false,
    }),
    reported: true,
    turnedOn: DEFAULT_ON,
    machineOnline: true,
    now: Date.parse("2026-12-21T12:10:00.000Z"),
  });
  assert(view.state === "out_of_limit", view.state);
  assert(view.resetAt === "2026-12-24T06:00:00.000Z", `reset ${view.resetAt}`);
  assert(view.reason === "Out of weekly limit, back Thu 24 Dec 07:00.", view.reason);
});

check("the reset time is in the person's own zone", () => {
  const view = launchToolState({
    spec: LAUNCH_TOOLS.find((t) => t.id === "claude")!,
    entry: entry({
      id: "claude",
      probe: {
        ok: false,
        at: "2026-12-21T12:00:00.000Z",
        detail: "You've hit your weekly limit · resets Dec 24, 6am (UTC)",
      },
      healthy: false,
    }),
    reported: true,
    turnedOn: DEFAULT_ON,
    machineOnline: true,
    now: Date.parse("2026-12-21T12:10:00.000Z"),
    timeZone: "America/New_York",
  });
  assert(view.reason === "Out of weekly limit, back Thu 24 Dec 01:00.", view.reason);
});

check("a tool that is off says who turned it off, and when", () => {
  const view = (id: string, over: Partial<ProviderInventoryEntry>, turnedOn: string[]) =>
    launchToolState({
      spec: LAUNCH_TOOLS.find((t) => t.id === id)!,
      entry: entry({ id, ...over }),
      reported: true,
      turnedOn,
      machineOnline: true,
    }).reason;
  assert(view("cursor", {}, []) === "Off until you turn it on.", "never chosen");
  assert(view("claude", {}, []) === "You turned it off on Compute.", "turned off by the person");
  const note = parkedNote("gemini.disabled-2026-12-01-ask-G");
  const parked = { installed: false, disabled: true, disabledNote: note };
  const said = view("gemini", parked, ["gemini"]);
  assert(said === "Turned off on this machine on 1 Dec 2026: ask G.", said);
  assert(parkedWords(parkedNote("gemini.off")) === "Turned off on this machine.", "no date");
  assert(parkedWords("later") === "Turned off on this machine: later.", "a word, no date");
  assert(!/[<>]/.test(parkedNote("x.disabled-<b>hi")), "only letters and digits are shown");
});

check("recommended pick never auto-selects Grok", () => {
  const machine = buildLaunchMachine({
    id: "cloud",
    snapshot: {
      channel: "cloud",
      observedAt: new Date().toISOString(),
      providerInventory: [
        entry({ id: "grok", models: ["grok-4"] }),
        entry({
          id: "claude",
          installed: false,
          path: null,
          auth: "none",
          healthy: false,
          probe: null,
        }),
      ],
      openTabs: [],
      machine: { hostname: "box", memAvailableMb: 4096, memTotalMb: 8192 },
    },
    connected: true,
    allowed: true,
    turnedOn: [...DEFAULT_ON, "grok"],
  });
  const rec = recommendLaunch({
    machines: [machine],
    projects: [{ name: "loki", dir: "/loki", agentPref: "grok", openSessions: [] }],
    activeProject: "loki",
    preferredChannel: "cloud",
  });
  assert(rec.toolId !== "grok", `recommended ${rec.toolId}`);
  assert(rec.model === "auto", "model default is not Auto");
  assert(rec.project === "loki", "project not taken from page context");
});

console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
process.exit(failures === 0 ? 0 : 1);
