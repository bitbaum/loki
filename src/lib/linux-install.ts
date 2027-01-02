/**
 * Which Loki Desktop package a Linux computer should get, from
 * `/etc/os-release`. Browsers only say "Linux"; the install script is the
 * one that reads the distro. Never guess a distro from a browser.
 *
 * Used by `/install.sh` (the same mapping, in POSIX sh) and by
 * `scripts/test/linux-install.ts`.
 */

export type LinuxPackage = "deb" | "rpm" | "nix" | "appimage";

export type LinuxInstallChoice = {
  /** ID or ID_LIKE family we recognised, or "unknown". */
  family: string;
  package: LinuxPackage;
  /** True when the package manager itself needs root (deb/rpm). */
  needsSudo: boolean;
};

const DEB = new Set(["debian", "ubuntu", "linuxmint", "pop", "elementary", "zorin", "raspbian"]);
const RPM = new Set([
  "fedora",
  "rhel",
  "centos",
  "rocky",
  "almalinux",
  "opensuse",
  "opensuse-tumbleweed",
  "opensuse-leap",
  "sles",
  "suse",
]);
const NIX = new Set(["nixos"]);

/** Parse KEY=value lines from os-release. Quotes stripped. */
export function parseOsRelease(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq);
    let value = line.slice(eq + 1);
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function tokensOf(release: Record<string, string>): string[] {
  const id = (release.ID ?? "").toLowerCase();
  const like = (release.ID_LIKE ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return [id, ...like].filter(Boolean);
}

/** Pure: os-release text → the package the install script should use. */
export function linuxInstallChoice(osRelease: string): LinuxInstallChoice {
  const tokens = tokensOf(parseOsRelease(osRelease));
  if (tokens.some((t) => NIX.has(t))) return { family: "nixos", package: "nix", needsSudo: false };
  if (tokens.some((t) => DEB.has(t))) {
    const family = tokens.find((t) => DEB.has(t)) ?? "debian";
    return { family, package: "deb", needsSudo: true };
  }
  if (tokens.some((t) => RPM.has(t))) {
    const family = tokens.find((t) => RPM.has(t)) ?? "fedora";
    return { family, package: "rpm", needsSudo: true };
  }
  const family = tokens[0] || "unknown";
  return { family, package: "appimage", needsSudo: false };
}

/**
 * What a browser may know: Linux, Mac or Windows, plus whether it is a
 * phone. Client hints (`userAgentData.platform`) win over the user agent
 * when they are there. Never a distro.
 */
export function browserSystem(input: {
  userAgent: string;
  platform?: string;
  uaPlatform?: string;
  maxTouchPoints?: number;
}): { system: "linux" | "mac" | "win"; handheld: boolean } {
  const ua = input.userAgent;
  const handheldUa = /Android|iPhone|iPod|IEMobile|Opera Mini|Mobile|iPad/i.test(ua);
  const iPadOs = /Macintosh/i.test(ua) && (input.maxTouchPoints ?? 0) > 1;
  const handheld = handheldUa || iPadOs;
  const hint = (input.uaPlatform ?? "").toLowerCase();
  if (hint.includes("win")) return { system: "win", handheld };
  if (hint.includes("mac")) return { system: "mac", handheld };
  if (hint.includes("linux") || hint.includes("android")) return { system: "linux", handheld };
  const said = `${ua} ${input.platform ?? ""}`.toLowerCase();
  if (said.includes("win")) return { system: "win", handheld };
  if (said.includes("mac")) return { system: "mac", handheld };
  return { system: "linux", handheld };
}

/**
 * Whether the browser itself says it runs on Tlonix: its user agent carries a
 * "Tlonix/<version>" token. The only distro a browser may name, and only then.
 */
export function saysTlonix(userAgent: string): boolean {
  return /(?:^|[\s(;])Tlonix\//.test(userAgent);
}
