/**
 * Whether Control is offered for a machine. The machine says what it can do:
 * an active graphical session, and portal access for the screen. Being listed
 * as a server or a desktop does not decide it. A Tlonix laptop enrolled
 * through tlonix.loki reports the same way once its screen helper is up.
 */
import { runnerHas } from "@/lib/runner-version";
import { REMOTE_DESKTOP_MIN_VERSION } from "@/lib/remote-session";

export type ScreenCapability = {
  graphical: boolean;
  portal: boolean;
  /** True only when this agent can host a live screen. Absent means it cannot. */
  canShareScreen?: boolean;
};

export function sanitizeScreenCapability(raw: unknown): ScreenCapability | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.graphical !== "boolean" || typeof r.portal !== "boolean") return undefined;
  return {
    graphical: r.graphical,
    portal: r.portal,
    ...(typeof r.canShareScreen === "boolean" ? { canShareScreen: r.canShareScreen } : {}),
  };
}

export function machineCanHostScreen(screen: ScreenCapability | undefined): boolean {
  return screen?.canShareScreen === true;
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
}): string | null {
  if (!input.online) return null;
  if (machineCanHostScreen(input.screen) && runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return null;
  if (isTlonix(input.osName))
    return `${input.name} is on, but its Loki agent cannot share the screen. Turn on screen sharing in Tlonix settings. That uses tlonix.loki.screenHelper once it ships. Until then, update the Loki agent with tlonix update.`;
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

export function controlOffer(input: {
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
}): "control" | "update" | "none" {
  if (!machineCanHostScreen(input.screen)) {
    if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return "update";
    return "none";
  }
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return "update";
  return "control";
}
