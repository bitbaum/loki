/**
 * What a Linux computer needs before Loki can take a picture of its screen,
 * and what to tell a person when that fails.
 *
 * A computer names what is wrong in the fixed words below. Only this module
 * turns those words into sentences and commands, so a host can never put its
 * own text on the screen of the person watching.
 */
import { parseOsRelease } from "@/lib/linux-install";

/** The parts the capture is made of. `desktop-sharing` is the desktop's own service. */
export const CAPTURE_PARTS = [
  "python",
  "python-gi",
  "gst-typelib",
  "gst-core",
  "gst-base",
  "gst-good",
  "gst-pipewire",
  "desktop-sharing",
] as const;
export type CapturePart = (typeof CAPTURE_PARTS)[number];

export const CAPTURE_FAMILIES = ["debian", "fedora", "arch", "nix", "other"] as const;
export type CaptureFamily = (typeof CAPTURE_FAMILIES)[number];

/** Why a computer that was asked could not send a picture. */
export const CAPTURE_DETAILS = ["missing-parts", "desktop", "no-frame", "stopped"] as const;
export type CaptureDetail = (typeof CAPTURE_DETAILS)[number];

const FAMILY_IDS: [Exclude<CaptureFamily, "other">, string[]][] = [
  ["nix", ["nixos"]],
  ["debian", ["debian", "ubuntu", "linuxmint", "pop", "elementary", "zorin", "raspbian"]],
  ["fedora", ["fedora", "rhel", "centos", "rocky", "almalinux"]],
  ["arch", ["arch", "archlinux", "manjaro", "endeavouros", "cachyos"]],
];

/** Pure: os-release text to the family whose package names apply. */
export function captureFamily(osRelease: string): CaptureFamily {
  const release = parseOsRelease(osRelease);
  const ids = [release.ID ?? "", ...(release.ID_LIKE ?? "").split(/\s+/)]
    .map((id) => id.toLowerCase())
    .filter(Boolean);
  for (const [family, known] of FAMILY_IDS) {
    if (ids.some((id) => known.includes(id))) return family;
  }
  return "other";
}

// One line per family that installs every part. The package manager skips
// what is already there, so the line is right whichever part is missing.
// Debian names are the ones in the Kubuntu 26.04 package list; Fedora and
// Arch names were checked against their public package indexes.
const INSTALL: Partial<Record<CaptureFamily, string>> = {
  debian:
    "sudo apt install python3-gi gir1.2-gstreamer-1.0 gstreamer1.0-pipewire gstreamer1.0-plugins-base gstreamer1.0-plugins-good",
  fedora:
    "sudo dnf install python3-gobject gstreamer1 gstreamer1-plugins-base gstreamer1-plugins-good pipewire-gstreamer",
  arch: "sudo pacman -S --needed python-gobject gstreamer gst-plugins-base gst-plugins-good gst-plugin-pipewire",
};

/** The line that installs the capture's parts, or null where Loki knows none. */
export function captureInstallCommand(family: CaptureFamily | undefined): string | null {
  return (family && INSTALL[family]) || null;
}

export function sanitizeCaptureParts(raw: unknown): CapturePart[] {
  if (!Array.isArray(raw)) return [];
  const known = new Set<string>(CAPTURE_PARTS);
  const parts = raw.filter((p): p is CapturePart => typeof p === "string" && known.has(p));
  return [...new Set(parts)];
}

export function asCaptureFamily(raw: unknown): CaptureFamily | undefined {
  return CAPTURE_FAMILIES.find((family) => family === raw);
}

export function asCaptureDetail(raw: unknown): CaptureDetail | undefined {
  return CAPTURE_DETAILS.find((detail) => detail === raw);
}

/** The capture helper's last word, as one of the four things a person can act on. */
export function captureDetailFromStatus(status: string): CaptureDetail | undefined {
  if (status === "missing-parts") return "missing-parts";
  if (status === "portal-unavailable" || status === "no-stream") return "desktop";
  if (status === "no-frame") return "no-frame";
  if (status === "pipeline" || status === "pipewire") return "stopped";
  return undefined;
}

export type CaptureAdvice = {
  /** What happened and what to do next, in one or two sentences. */
  body: string;
  /** A line to run in a terminal on that computer, when there is one. */
  command: string | null;
};

function missingPartsAdvice(
  machineName: string,
  family: CaptureFamily | undefined,
  parts: readonly CapturePart[] = [],
): CaptureAdvice {
  if (parts.length > 0 && parts.every((part) => part === "desktop-sharing"))
    return {
      body: `The desktop on ${machineName} does not offer its screen to apps right now. Sign out and in again on ${machineName}. If it stays like this, that desktop may not support screen sharing.`,
      command: null,
    };
  if (family === "nix")
    return {
      body: `The Loki Desktop on ${machineName} is missing a program that takes the picture of the screen. Update it on ${machineName}. On Tlonix, run tlonix update.`,
      command: null,
    };
  const command = captureInstallCommand(family);
  if (command)
    return {
      body: `A program that takes the picture of the screen is not installed on ${machineName}. Open a terminal on ${machineName} and run this line, then try again.`,
      command,
    };
  return {
    body: `A program that takes the picture of the screen is not installed on ${machineName}. It needs GStreamer with its PipeWire and JPEG parts, and the Python GObject bindings. Install them on ${machineName}, then try again.`,
    command: null,
  };
}

/** What to tell the person watching when a computer could not send a picture. */
export function captureAdvice(input: {
  machineName: string;
  detail: CaptureDetail;
  family?: CaptureFamily;
}): CaptureAdvice {
  const { machineName, detail, family } = input;
  if (detail === "missing-parts") return missingPartsAdvice(machineName, family);
  if (detail === "desktop")
    return {
      body: `The desktop on ${machineName} did not give Loki its screen. Sign out and in again on ${machineName}, then try again. If it stays like this, that desktop may not support screen sharing for apps.`,
      command: null,
    };
  if (detail === "no-frame")
    return {
      body: `${machineName} allowed it, but no picture arrived in the first seconds. Wake its screen or move the mouse on ${machineName}, then try again.`,
      command: null,
    };
  return {
    body: `The program that takes the picture stopped on ${machineName}. Try again. If it happens again, restart Loki Desktop on ${machineName}.`,
    command: null,
  };
}

/**
 * Before anybody asks: why a computer cannot show its screen and what to do
 * there, with the line to run kept apart where one line repairs it. Null when
 * the computer reported nothing missing.
 */
export function missingPartsSteps(input: {
  machineName: string;
  missing: readonly CapturePart[] | undefined;
  family: CaptureFamily | undefined;
}): { text: string; command: string | null } | null {
  if (!input.missing || input.missing.length === 0) return null;
  const advice = missingPartsAdvice(input.machineName, input.family, input.missing);
  return {
    text: `${input.machineName} is on, but it cannot show its screen yet. ${advice.body}`,
    command: advice.command,
  };
}
