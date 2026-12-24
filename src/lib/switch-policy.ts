/**
 * Per-user switching policy (R89, R93, R107).
 *
 * Each model or provider, and each machine, is either automatic or ask.
 * Grok and Grok Bot are never automatic, whatever the stored policy says.
 * A tool that charges for each use is asked about every time.
 */
export type SwitchMode = "automatic" | "ask";

export type SwitchPolicy = {
  tools: Record<string, SwitchMode>;
  machines: Record<string, SwitchMode>;
  models: Record<string, SwitchMode>;
  /** Work goes only to the person's own computers (R928), unless they pick
   *  Loki Cloud themselves, for a project or for one start. */
  onlyMine?: true;
};

export const NEVER_AUTOMATIC = new Set(["grok", "grok-bot", "grokbot"]);

export const EMPTY_SWITCH_POLICY: SwitchPolicy = { tools: {}, machines: {}, models: {} };

export function parseSwitchPolicy(raw: unknown): SwitchPolicy {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const read = (value: unknown): Record<string, SwitchMode> => {
    if (!value || typeof value !== "object") return {};
    const out: Record<string, SwitchMode> = {};
    for (const [key, mode] of Object.entries(value as Record<string, unknown>)) {
      if (mode === "automatic" || mode === "ask") out[key.toLowerCase()] = mode;
    }
    return out;
  };
  return {
    tools: read(src.tools),
    machines: read(src.machines),
    models: read(src.models),
    ...(src.onlyMine === true ? { onlyMine: true as const } : {}),
  };
}

export function policyFromFleetSettings(settings: unknown): SwitchPolicy {
  const raw = (settings as { switchPolicy?: unknown } | null)?.switchPolicy;
  return parseSwitchPolicy(raw);
}

/** The whole policy in one choice (R928); "own" is a mix the person set by hand. */
export type SwitchPreset = "automatic" | "ask" | "own";

const MACHINE_IDS = ["cloud", "local"] as const;

export function presetPolicy(
  preset: Exclude<SwitchPreset, "own">,
  tools: readonly string[],
): SwitchPolicy {
  if (preset === "ask") return { tools: {}, machines: {}, models: {} };
  return {
    tools: Object.fromEntries(
      tools.filter((t) => !NEVER_AUTOMATIC.has(t)).map((t) => [t, "automatic" as const]),
    ),
    machines: Object.fromEntries(MACHINE_IDS.map((m) => [m, "automatic" as const])),
    models: {},
  };
}

export function presetOf(policy: SwitchPolicy, tools: readonly string[]): SwitchPreset {
  if (Object.keys(policy.models).length > 0) return "own";
  const modes = [
    ...tools.filter((t) => !NEVER_AUTOMATIC.has(t)).map((t) => policy.tools[t] ?? "ask"),
    ...MACHINE_IDS.map((m) => policy.machines[m] ?? "ask"),
  ];
  return modes.every((m) => m === "ask")
    ? "ask"
    : modes.every((m) => m === "automatic")
      ? "automatic"
      : "own";
}

export type SwitchTarget = {
  tool?: string | null;
  model?: string | null;
  machine?: string | null;
  /** It charges for each use there (lib/agents/tool-order billsByUse). */
  billed?: boolean;
};

/** Grok is never automatic, nor is what costs money by the use. Anything else
 *  defaults to ask until the person chooses. */
export function switchModeFor(policy: SwitchPolicy, target: SwitchTarget): SwitchMode {
  const tool = target.tool?.toLowerCase() ?? "";
  if (policy.onlyMine && target.machine?.toLowerCase() === "cloud") return "ask";
  if (NEVER_AUTOMATIC.has(tool) || target.billed) return "ask";
  if (target.model && policy.models[target.model.toLowerCase()]) {
    return policy.models[target.model.toLowerCase()]!;
  }
  if (tool && policy.tools[tool]) return policy.tools[tool]!;
  if (target.machine && policy.machines[target.machine.toLowerCase()]) {
    return policy.machines[target.machine.toLowerCase()]!;
  }
  return "ask";
}

export function maySwitchAutomatically(policy: SwitchPolicy, target: SwitchTarget): boolean {
  return switchModeFor(policy, target) === "automatic";
}
