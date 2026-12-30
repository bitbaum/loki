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
};

export function sanitizeScreenCapability(raw: unknown): ScreenCapability | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.graphical !== "boolean" || typeof r.portal !== "boolean") return undefined;
  return { graphical: r.graphical, portal: r.portal };
}

/** The machine reported a live graphical session that can share its screen. */
export function machineCanShareScreen(screen: ScreenCapability | undefined): boolean {
  return screen?.graphical === true;
}

/** Keyboard and mouse need the Linux portal. macOS and Windows report portal false. */
export function machineCanControl(screen: ScreenCapability | undefined): boolean {
  return screen?.graphical === true && screen.portal === true;
}

export function controlOffer(input: {
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
}): "control" | "update" | "none" {
  if (!machineCanShareScreen(input.screen)) {
    // An older desktop has not learned to report the screen yet.
    if (input.screen === undefined && !runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
      return "update";
    return "none";
  }
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION)) return "update";
  return "control";
}
