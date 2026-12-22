/**
 * Permission level per session (R57): green, yellow or red, read from the
 * AI tool's real mode. A mode that cannot be read is unknown.
 */
export type PermissionLevel = "green" | "yellow" | "red" | "unknown";

export function permissionLevelOf(mode: string | null | undefined): PermissionLevel {
  if (!mode?.trim()) return "unknown";
  const m = mode.toLowerCase();
  if (/full access|yolo|bypass|danger|skip.?permission|never/.test(m)) return "red";
  if (/ask|read.?only|careful|untrusted|plan/.test(m)) return "green";
  if (/approv|on-request|workspace|balanced|accept.?edit|auto/.test(m)) return "yellow";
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
