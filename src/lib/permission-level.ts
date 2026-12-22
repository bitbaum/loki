/**
 * Permission level per session (R57): green, yellow or red, read from the
 * AI tool's real mode. A mode that cannot be read is unknown.
 */
export type PermissionLevel = "green" | "yellow" | "red" | "unknown";

export function permissionLevelOf(mode: string | null | undefined): PermissionLevel {
  if (!mode?.trim()) return "unknown";
  const m = mode.toLowerCase();
  if (/full access|yolo|bypass|danger|skip.?permission|never|no checks/.test(m)) return "red";
  if (/^(?:default|manual)$|ask|read.?only|careful|untrusted|plan/.test(m)) return "green";
  if (/approv|on-request|workspace|balanced|accept.?edit|edits freely|auto/.test(m))
    return "yellow";
  return "unknown";
}

export function permissionLevelLabel(level: PermissionLevel): string {
  switch (level) {
    case "green":
      return "Green, careful: the AI tool asks before it changes anything.";
    case "yellow":
      return "Yellow, balanced: routine work runs; risky actions still ask.";
    case "red":
      return "Red, full access: no approval prompts. Guardrails stay as instructions.";
    default:
      return "Access level unknown.";
  }
}

export function permissionBadge(level: PermissionLevel): string {
  switch (level) {
    case "green":
      return "Green · careful";
    case "yellow":
      return "Yellow · balanced";
    case "red":
      return "Red · full access";
    default:
      return "Access unknown";
  }
}

/** The level a new session is started at, applied to the AI tool's own setting. */
export const LAUNCH_PERMISSIONS = ["ask", "auto", "full"] as const;
export type LaunchPermission = (typeof LAUNCH_PERMISSIONS)[number];

export const LAUNCH_PERMISSION_CHOICES: Record<
  LaunchPermission,
  { label: string; means: string; level: PermissionLevel }
> = {
  ask: {
    label: "Ask first",
    means: "Asks you before it changes a file or runs a command.",
    level: "green",
  },
  auto: {
    label: "Balanced",
    means: "Routine work runs without asking. Risky steps still ask.",
    level: "yellow",
  },
  full: {
    label: "Full access",
    means: "Runs everything without asking. The machine it runs on is the only limit.",
    level: "red",
  },
};

/**
 * The levels a tool can really be started at, by its launch flags
 * (`buildLaunchCommand` of each adapter). Cursor and Grok have no middle
 * level, so none is offered. A tool that is not here offers no choice.
 */
const LEVELS_BY_TOOL: Record<string, readonly LaunchPermission[]> = {
  claude: ["ask", "auto", "full"],
  codex: ["ask", "auto", "full"],
  gemini: ["ask", "auto", "full"],
  cursor: ["ask", "full"],
  grok: ["ask", "full"],
};

export function launchPermissionsFor(tool: string | null | undefined): readonly LaunchPermission[] {
  return LEVELS_BY_TOOL[tool ?? ""] ?? [];
}

/**
 * The level a session starts at when nobody picked one (R57 point 4). The
 * owner runs full access everywhere. Anyone else starts at the recommended
 * level, never silently at full access.
 */
export function defaultLaunchPermission(input: {
  tool: string | null | undefined;
  isOwner: boolean;
}): { level: LaunchPermission; why: string } | null {
  const offered = launchPermissionsFor(input.tool);
  if (offered.length === 0) return null;
  if (input.isOwner && offered.includes("full")) {
    return { level: "full", why: "Your sessions start at full access." };
  }
  return offered.includes("auto")
    ? { level: "auto", why: "Recommended: routine work runs, and risky steps still ask you." }
    : { level: "ask", why: "Recommended: this AI tool has no middle level, so it asks you." };
}

/** The level to launch with: the one asked for when the tool has it, else the default. */
export function resolveLaunchPermission(input: {
  tool: string;
  isOwner: boolean;
  asked?: LaunchPermission | null;
}): LaunchPermission | undefined {
  if (input.asked && launchPermissionsFor(input.tool).includes(input.asked)) return input.asked;
  return defaultLaunchPermission(input)?.level;
}
