/**
 * One label per AI tool, used by Compute, Inference and New session.
 * Raw enum words never reach the screen.
 */
export type ToolCapacity = "available" | "nearly-used-up" | "out" | "unknown";

export function toolCapacityOf(input: { remaining: number | null; out: boolean }): ToolCapacity {
  if (input.out || input.remaining === 0) return "out";
  if (input.remaining !== null && input.remaining < 0.25) return "nearly-used-up";
  if (input.remaining !== null) return "available";
  return "unknown";
}

export function toolStateLabel(state: string | null | undefined): string {
  switch ((state ?? "").toLowerCase().replace(/_/g, "-")) {
    case "ready":
    case "available":
    case "signed-in":
      return "Available";
    case "nearly-used-up":
      return "Nearly used up";
    case "out":
    case "out-of-limit":
    case "quota":
      return "Out of limit";
    case "not-installed":
      return "Not installed";
    case "turned-off":
    case "off":
      return "Turned off";
    case "signed-out":
    case "not-signed-in":
      return "Not signed in";
    case "not-working":
    case "check-failed":
    case "error":
      return "Not working";
    case "not-reported":
    case "not-checked":
    case "unknown":
      return "Not checked yet";
    default:
      return state?.trim() ? state : "Not checked yet";
  }
}

export function formatReset(
  isoOrMs: string | number | null | undefined,
  timeZone?: string,
): string | null {
  if (isoOrMs === null || isoOrMs === undefined || isoOrMs === "") return null;
  const at = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(at) || new Date(at).getUTCFullYear() < 2020) return null;
  // "Thu 24 Dec 07:00", in the owner's zone: the box itself runs on UTC.
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timeZone || "Europe/Zurich",
  })
    .format(new Date(at))
    .replace(/,/g, "");
}
