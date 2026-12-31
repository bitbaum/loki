/**
 * Whether Control is offered for a machine. The machine says what it can do:
 * an active graphical session, and portal access for the screen. Being listed
 * as a server or a desktop does not decide it. A Tlonix laptop enrolled
 * through tlonix.loki reports the same way once its screen helper is up.
 */
import { runnerHas } from "@/lib/runner-version";
import { REMOTE_DESKTOP_MIN_VERSION } from "@/lib/remote-session";
import {
  asCaptureFamily,
  missingPartsNote,
  sanitizeCaptureParts,
  type CaptureFamily,
  type CapturePart,
} from "@/lib/remote-capture";

export type ScreenCapability = {
  graphical: boolean;
  portal: boolean;
  /**
   * True only when this agent can host a live screen. Absent on Loki Desktop
   * before 0.8.111: the server then infers it.
   */
  canShareScreen?: boolean;
  /**
   * What the capture lacks on this computer, when it checked and found
   * something missing. Absent means nothing is known to be missing.
   */
  missing?: CapturePart[];
  /** Whose package names apply there, so the advice can name the right line. */
  family?: CaptureFamily;
};

export type HostReport = {
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
  /** The headless loki-agent, not Loki Desktop. */
  headless?: boolean;
};

export function sanitizeScreenCapability(raw: unknown): ScreenCapability | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.graphical !== "boolean" || typeof r.portal !== "boolean") return undefined;
  const missing = sanitizeCaptureParts(r.missing);
  const family = asCaptureFamily(r.family);
  return {
    graphical: r.graphical,
    portal: r.portal,
    ...(typeof r.canShareScreen === "boolean" ? { canShareScreen: r.canShareScreen } : {}),
    ...(missing.length > 0 ? { missing } : {}),
    ...(missing.length > 0 && family ? { family } : {}),
  };
}

/**
 * Whether this machine can host View. An explicit canShareScreen wins.
 * When the field is missing, Loki Desktop 0.8.109 or newer with a graphical
 * session counts as capable. The headless agent, and an older Desktop, do not.
 */
export function machineCanHostScreen(input: HostReport): boolean {
  if (input.screen?.canShareScreen === true) return true;
  if (input.screen?.canShareScreen === false) return false;
  if (input.headless) return false;
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return false;
  return input.screen?.graphical === true;
}

export function isTlonix(osName: string | null | undefined): boolean {
  return Boolean(osName && /^tlonix\b/i.test(osName.trim()));
}

/** Why View is off, or null when this machine can host. */
export function cannotHostReason(input: {
  name: string;
  online: boolean;
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
  osName?: string | null;
  headless?: boolean;
}): string | null {
  if (!input.online) return null;
  if (machineCanHostScreen(input) && runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return null;
  // The computer said exactly what it lacks: that is the next action.
  const missing = missingPartsNote({
    machineName: input.name,
    missing: input.screen?.missing,
    family: input.screen?.family,
  });
  if (missing && runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return missing;
  if (isTlonix(input.osName))
    return `${input.name} is on, but its Loki agent cannot share the screen. Check that screen sharing is enabled on that computer. To update Tlonix, run tlonix update.`;
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return `${input.name} is on, but its Loki Desktop is too old to share the screen. Update Loki Desktop on that computer.`;
  if (input.screen?.graphical === false)
    return `${input.name} is on, but it has no graphical session, so there is no screen to share.`;
  return `${input.name} is on, but its agent cannot share the screen. Update Loki Desktop on that computer.`;
}

/** The machine reported a live graphical session that can share its screen. */
export function machineCanShareScreen(screen: ScreenCapability | undefined): boolean {
  return screen?.graphical === true;
}

/** Keyboard and mouse need the Linux portal. macOS and Windows report portal false. */
export function machineCanControl(screen: ScreenCapability | undefined): boolean {
  return screen?.graphical === true && screen.portal === true;
}

export function runnerProductName(
  osName: string | null | undefined,
  screen: ScreenCapability | undefined,
): "Loki agent" | "Loki Desktop" {
  if (isTlonix(osName) && screen?.canShareScreen !== true) return "Loki agent";
  if (screen?.graphical === false) return "Loki agent";
  return "Loki Desktop";
}

export function controlOffer(input: HostReport): "control" | "update" | "none" {
  if (!machineCanHostScreen(input)) {
    if (!input.headless && !runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return "update";
    return "none";
  }
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return "update";
  return "control";
}
