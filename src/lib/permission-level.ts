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
      return "Access level not read yet.";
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
      return "Access not read yet";
  }
}

/** The level a new session is started at, applied to the AI tool's own setting. */
export const LAUNCH_PERMISSIONS = ["ask", "auto", "full"] as const;
export type LaunchPermission = (typeof LAUNCH_PERMISSIONS)[number];

export const LAUNCH_PERMISSION_CHOICES: Record<
  LaunchPermission,
  {
    label: string;
    means: string;
    /** What can go wrong at this level, in one sentence (R61). */
    risk: string;
    level: PermissionLevel;
  }
> = {
  ask: {
    label: "Ask first",
    means: "Asks you before it changes a file or runs a command.",
    risk: "It stops at every question until you answer, so it does little while you are away.",
    level: "green",
  },
  auto: {
    label: "Balanced",
    means: "Routine work runs without asking. Risky steps still ask.",
    risk: "It can change files you did not expect; git keeps the old ones.",
    level: "yellow",
  },
  full: {
    label: "Full access",
    means: "Runs everything without asking. The machine it runs on is the only limit.",
    risk: "It can delete files, push, or spend money without asking.",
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

/**
 * What New session starts on and why (R61): yellow for the owner and for normal
 * building, green for anyone else's first session or a project people use
 * live. Never red: full access is the person's own pick in the form (G, 2 Jan
 * 2027). An unattended start keeps `defaultLaunchPermission`, since nobody is
 * there to answer.
 */
export function recommendLaunchPermission(input: {
  tool: string | null | undefined;
  isOwner: boolean;
  firstSession: boolean;
  live: boolean;
}): { level: LaunchPermission; why: string } | null {
  const usual = defaultLaunchPermission({ tool: input.tool, isOwner: false });
  if (!usual) return null;
  if (input.isOwner) {
    return input.live
      ? { ...usual, why: `${usual.why} This project is live: Ask first asks before each change.` }
      : usual;
  }
  if (input.firstSession) {
    return {
      level: "ask",
      why: "Recommended for a first session: you see each step before it happens.",
    };
  }
  if (input.live) {
    return {
      level: "ask",
      why: "Recommended here: people use this project live, so each change asks you first.",
    };
  }
  return usual;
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

/** The level Codex runs a turn at, from the two settings it writes down with it. */
export function codexPermission(approval: unknown, sandbox: unknown): LaunchPermission | undefined {
  const type = (sandbox as { type?: unknown } | null | undefined)?.type;
  if (typeof type !== "string" || !approval) return undefined;
  if (type === "read-only" || approval === "untrusted") return "ask";
  // Nothing asks and nothing but the machine holds it.
  if (approval === "never" && type !== "workspace-write") return "full";
  return "auto";
}

const CLAUDE_MODE_LEVEL: Record<string, LaunchPermission> = {
  default: "ask",
  manual: "ask",
  plan: "ask",
  acceptEdits: "auto",
  auto: "auto",
  bypassPermissions: "full",
};

/** Claude Code's permission mode as a level; undefined for one we do not know. */
export const claudePermission = (mode: unknown): LaunchPermission | undefined =>
  typeof mode === "string" ? CLAUDE_MODE_LEVEL[mode] : undefined;
