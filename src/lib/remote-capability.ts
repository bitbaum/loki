/**
 * Whether Control is offered for a machine. The machine says what it can do:
 * an active graphical session, and portal access for the screen. Being listed
 * as a server or a desktop does not decide it. A Tlonix laptop enrolled
 * through tlonix.loki reports the same way once its screen helper is up.
 *
 * The report itself, and the one reading of it, are in lib/screen-report.
 */
import { runnerHas } from "@/lib/runner-version";
import { REMOTE_DESKTOP_MIN_VERSION } from "@/lib/remote-session";
import { missingPartsSteps } from "@/lib/remote-capture";
import type { ScreenCapability } from "@/lib/screen-report";

export { sanitizeScreenCapability, type ScreenCapability } from "@/lib/screen-report";

export type HostReport = {
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
  /** The headless loki-agent, not Loki Desktop. */
  headless?: boolean;
};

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

export type HostInput = {
  name: string;
  online: boolean;
  version: string | null | undefined;
  screen: ScreenCapability | undefined;
  osName?: string | null;
  headless?: boolean;
};

export type HostGap = {
  text: string;
  /** False only where there is nothing to do: it has no screen. */
  fixable: boolean;
  /** The line to run on that computer, where one line repairs it. */
  command?: string;
};

/** Why a computer that is on cannot show its screen, or null when it can. */
export function hostGap(input: HostInput): HostGap | null {
  if (!input.online) return null;
  if (machineCanHostScreen(input) && runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return null;
  // The computer said exactly what it lacks: that is the next action.
  const missing = missingPartsSteps({
    machineName: input.name,
    missing: input.screen?.missing,
    family: input.screen?.family,
  });
  if (missing && runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return {
      text: missing.text,
      fixable: true,
      ...(missing.command ? { command: missing.command } : {}),
    };
  if (isTlonix(input.osName))
    return {
      text: `${input.name} is on, but its Loki agent cannot share the screen. Check that screen sharing is enabled on that computer. To update Tlonix, run tlonix update.`,
      fixable: true,
    };
  if (!runnerHas(input.version, REMOTE_DESKTOP_MIN_VERSION))
    return {
      text: `${input.name} is on, but its Loki Desktop is too old to share the screen. Update Loki Desktop on that computer.`,
      fixable: true,
    };
  if (input.screen?.graphical === false)
    return {
      text: `${input.name} is on, but it has no graphical session, so there is no screen to share.`,
      fixable: false,
    };
  return {
    text: `${input.name} is on, but its agent cannot share the screen. Update Loki Desktop on that computer.`,
    fixable: true,
  };
}

/** Why View is off, in one string, or null when this machine can host. */
export function cannotHostReason(input: HostInput): string | null {
  const gap = hostGap(input);
  if (!gap) return null;
  return gap.command ? `${gap.text} ${gap.command}` : gap.text;
}

/** The machine reported a live graphical session that can share its screen. */
export function machineCanShareScreen(screen: ScreenCapability | undefined): boolean {
  return screen?.graphical === true;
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
