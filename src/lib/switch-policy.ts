/**
 * Per-user switching policy (R89, R93, R107).
 *
 * Each model or provider, and each machine, is either automatic or ask.
 * Grok and Grok Bot are never automatic, whatever the stored policy says.
 * An installer never turns a tool on.
 */
export type SwitchMode = "automatic" | "ask";

export type SwitchPolicy = {
  tools: Record<string, SwitchMode>;
  machines: Record<string, SwitchMode>;
  models: Record<string, SwitchMode>;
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
  return { tools: read(src.tools), machines: read(src.machines), models: read(src.models) };
}

export function policyFromFleetSettings(settings: unknown): SwitchPolicy {
  const raw = (settings as { switchPolicy?: unknown } | null)?.switchPolicy;
  return parseSwitchPolicy(raw);
}

/** Grok is never automatic. Anything else defaults to ask until the person chooses. */
export function switchModeFor(
  policy: SwitchPolicy,
  target: { tool?: string | null; model?: string | null; machine?: string | null },
): SwitchMode {
  const tool = target.tool?.toLowerCase() ?? "";
  if (NEVER_AUTOMATIC.has(tool)) return "ask";
  if (target.model && policy.models[target.model.toLowerCase()]) {
    return policy.models[target.model.toLowerCase()]!;
  }
  if (tool && policy.tools[tool]) return policy.tools[tool]!;
  if (target.machine && policy.machines[target.machine.toLowerCase()]) {
    return policy.machines[target.machine.toLowerCase()]!;
  }
  return "ask";
}

export function maySwitchAutomatically(
  policy: SwitchPolicy,
  target: { tool?: string | null; model?: string | null; machine?: string | null },
): boolean {
  return switchModeFor(policy, target) === "automatic";
}

/** An installer never turns a tool on. The Off switch stays as the person set it. */
export function toolOnAfterInstall(currentlyOn: boolean): boolean {
  return currentlyOn;
}
