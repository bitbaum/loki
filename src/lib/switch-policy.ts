/**
 * Per-user switching policy (R89, R93, R107).
 *
 * Each model or provider, and each machine, is either automatic or ask. What
 * nobody chose follows AUTOMATIC_BY_DEFAULT: the next of Claude, Codex and
 * Gemini takes over by itself, and everything else asks (G, 29 Dec 2026).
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

/** Work that ran out of one tool goes on with these unless the person said no. */
export const AUTOMATIC_BY_DEFAULT = new Set(["claude", "codex", "gemini"]);

/** Nothing chosen: every answer is the default. */
export const EMPTY_SWITCH_POLICY: SwitchPolicy = { tools: {}, machines: {}, models: {} };

/** For when the saved policy could not be read: it may say no, so Loki asks. */
export const UNREAD_SWITCH_POLICY: SwitchPolicy = {
  tools: Object.fromEntries([...AUTOMATIC_BY_DEFAULT].map((tool) => [tool, "ask" as const])),
  machines: {},
  models: {},
};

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

/** Marks a saved policy whose missing tools mean "not chosen". */
const SAVED_FORM = 2;

/** The form a policy is stored in. */
export function storedSwitchPolicy(policy: SwitchPolicy): SwitchPolicy & { form: number } {
  return { ...parseSwitchPolicy(policy), form: SAVED_FORM };
}

export function policyFromFleetSettings(settings: unknown): SwitchPolicy {
  const raw = (settings as { switchPolicy?: unknown } | null)?.switchPolicy;
  const policy = parseSwitchPolicy(raw);
  // "Ask first" used to be stored as nothing at all. That was somebody's
  // answer, so it stays one.
  const choseAsk =
    Boolean(raw) &&
    (raw as { form?: unknown }).form !== SAVED_FORM &&
    !policy.onlyMine &&
    [policy.tools, policy.machines, policy.models].every((m) => Object.keys(m).length === 0);
  return choseAsk ? UNREAD_SWITCH_POLICY : policy;
}

/** Every AI tool in one choice; "own" is a mix the person set by hand. */
export type SwitchPreset = "automatic" | "ask" | "own";

const MACHINE_IDS = ["cloud", "local"] as const;

/** Written out tool by tool, so a saved choice is never taken for a default. */
export function presetPolicy(
  preset: Exclude<SwitchPreset, "own">,
  tools: readonly string[],
): SwitchPolicy {
  return {
    tools: Object.fromEntries(
      tools.filter((t) => !NEVER_AUTOMATIC.has(t)).map((t) => [t, preset] as const),
    ),
    machines: Object.fromEntries(MACHINE_IDS.map((m) => [m, preset] as const)),
    models: {},
  };
}

/** What a tool does when nobody chose for it. */
export const defaultToolMode = (tool: string): SwitchMode =>
  AUTOMATIC_BY_DEFAULT.has(tool) ? "automatic" : "ask";

/** Which preset `tools` are on. Judged by the tools alone: whether work may
 *  also change machine is set, and shown, by itself. */
export function presetOf(policy: SwitchPolicy, tools: readonly string[]): SwitchPreset {
  if (Object.keys(policy.models).length > 0) return "own";
  const modes = tools
    .filter((t) => !NEVER_AUTOMATIC.has(t))
    .map((t) => policy.tools[t] ?? defaultToolMode(t));
  return modes.every((m) => m === "ask")
    ? "ask"
    : modes.every((m) => m === "automatic")
      ? "automatic"
      : "own";
}

/** Whether the person chose for any of `tools`, or all of it is the default. */
export function policyIsSaved(policy: SwitchPolicy, tools: readonly string[]): boolean {
  return Object.keys(policy.models).length > 0 || tools.some((t) => policy.tools[t] !== undefined);
}

export type SwitchTarget = {
  tool?: string | null;
  model?: string | null;
  machine?: string | null;
  /** It charges for each use there (lib/agents/tool-order billsByUse). */
  billed?: boolean;
};

/** What the person chose for this target; null when they never did. Grok is
 *  never automatic, nor is what costs money by the use. */
function chosenMode(policy: SwitchPolicy, target: SwitchTarget): SwitchMode | null {
  const tool = target.tool?.toLowerCase() ?? "";
  const machine = target.machine?.toLowerCase() ?? "";
  if (policy.onlyMine && machine === "cloud") return "ask";
  if (NEVER_AUTOMATIC.has(tool) || target.billed) return "ask";
  return (
    policy.models[target.model?.toLowerCase() ?? ""] ??
    policy.tools[tool] ??
    policy.machines[machine] ??
    null
  );
}

export function switchModeFor(policy: SwitchPolicy, target: SwitchTarget): SwitchMode {
  return chosenMode(policy, target) ?? defaultToolMode(target.tool?.toLowerCase() ?? "");
}

export function maySwitchAutomatically(policy: SwitchPolicy, target: SwitchTarget): boolean {
  return switchModeFor(policy, target) === "automatic";
}

/** Automatic because the person said so, not by default: for changes that are
 *  not a tool running out, like a cheaper model in the middle of a session. */
export function choseAutomatic(policy: SwitchPolicy, target: SwitchTarget): boolean {
  return chosenMode(policy, target) === "automatic";
}
