/**
 * Updating Loki Desktop from Loki: what a computer answers to "Update", and
 * how the page says it. Pure; the computer's half is desktop/src/main/app-update.ts.
 */
import { compareVersions } from "@/lib/prd/changes";

/** The first Loki Desktop that can be asked. An older one is updated by hand, once. */
export const UPDATES_FROM = "0.8.99";

export type InstallFormat = "deb" | "rpm" | "appimage" | "dmg" | "exe" | "unknown";

export type UpdateAnswer =
  /** It has the newest already. */
  | { state: "current" }
  /** It installs and opens again by itself. */
  | { state: "installing"; version: string }
  /** Ubuntu and Debian: that computer shows its own password window first. */
  | { state: "password"; version: string }
  /** Sessions are working there; nothing happened. */
  | { state: "busy"; working: number }
  /** This kind of installation cannot do it itself. */
  | { state: "by-hand"; why: "mac" | "system" };

/** What asking for the update means on this installation. */
export function howItUpdates(
  format: InstallFormat,
): { itself: true; password: boolean } | { itself: false; why: "mac" | "system" } {
  if (format === "exe" || format === "appimage") return { itself: true, password: false };
  if (format === "deb") return { itself: true, password: true };
  // Not signed by Apple yet, and macOS lets only a signed app replace itself.
  return { itself: false, why: format === "dmg" ? "mac" : "system" };
}

export const canBeAsked = (version: string): boolean => compareVersions(version, UPDATES_FROM) >= 0;

const VERSION = /^\d+(\.\d+){1,3}$/;

/** What a computer answered, checked before a page shows it; null when it is not an answer. */
export function readUpdateAnswer(text: unknown): UpdateAnswer | null {
  let raw: Record<string, unknown> | null;
  try {
    raw = JSON.parse(String(text ?? "")) as Record<string, unknown> | null;
  } catch {
    return null;
  }
  const version =
    typeof raw?.version === "string" && VERSION.test(raw.version) ? raw.version : null;
  switch (raw?.state) {
    case "current":
      return { state: "current" };
    case "installing":
    case "password":
      return version ? { state: raw.state, version } : null;
    case "busy":
      return Number.isInteger(raw.working) && (raw.working as number) > 0
        ? { state: "busy", working: Math.min(raw.working as number, 999) }
        : null;
    case "by-hand":
      return { state: "by-hand", why: raw.why === "mac" ? "mac" : "system" };
    default:
      return null;
  }
}
