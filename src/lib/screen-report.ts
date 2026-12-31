/**
 * What a computer says about its own screen: whether there is one, whether it
 * can be shown and used from another device, and what is missing when not.
 *
 * This is the one reading of that report. The server reads a heartbeat with
 * it and the headless agent reads the screen helper's file with it, so a part
 * added to the report cannot be lost on the way. It imports nothing but the
 * capture's fixed words: Loki Desktop and the agent load it too.
 */
import {
  asCaptureFamily,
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
  /**
   * Whether keyboard and mouse can be used there, as the computer itself
   * found. Absent while it has not checked, and from a Loki Desktop that does
   * not say yet: nothing is assumed then.
   */
  canControl?: boolean;
  /** The one thing that is not there, when it cannot. */
  controlLack?: ControlLack;
  /**
   * Wayland only: whether the desktop there still keeps the person's earlier
   * yes, so that its own question does not open again. Only that it is kept,
   * never the permission itself.
   */
  standing?: { view: boolean; control: boolean };
};

/**
 * Why keyboard and mouse cannot be used on a computer, in fixed words:
 * `system` is macOS and Windows, where it is not built; `desktop-input` is a
 * Wayland desktop that does not let apps press keys; `xdotool` is the program
 * an X11 desktop needs for it.
 */
export const CONTROL_LACKS = ["system", "desktop-input", "xdotool"] as const;
export type ControlLack = (typeof CONTROL_LACKS)[number];

function sanitizeStanding(raw: unknown): ScreenCapability["standing"] {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.view !== "boolean" || typeof r.control !== "boolean") return undefined;
  return { view: r.view, control: r.control };
}

/** A part the computer did not report is left out, never filled in. */
export function sanitizeScreenCapability(raw: unknown): ScreenCapability | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.graphical !== "boolean" || typeof r.portal !== "boolean") return undefined;
  const missing = sanitizeCaptureParts(r.missing);
  const family = asCaptureFamily(r.family);
  const controlLack = CONTROL_LACKS.find((lack) => lack === r.controlLack);
  const standing = sanitizeStanding(r.standing);
  return {
    graphical: r.graphical,
    portal: r.portal,
    ...(typeof r.canShareScreen === "boolean" ? { canShareScreen: r.canShareScreen } : {}),
    ...(missing.length > 0 ? { missing } : {}),
    ...(missing.length > 0 && family ? { family } : {}),
    ...(typeof r.canControl === "boolean" ? { canControl: r.canControl } : {}),
    ...(r.canControl === false && controlLack ? { controlLack } : {}),
    ...(standing ? { standing } : {}),
  };
}
