/**
 * Where Loki Desktop's releases are served from: Loki itself, at
 * /download/desktop/<file> (src/app/download/desktop/[file]/route.ts).
 *
 * They were on github.com/bitbaum/loki-releases until GitHub hid the bitbaum
 * organisation from anyone not signed in (November 2026): every download
 * link and every update check answered 404, so nobody could install Loki
 * Desktop and no machine could update it (found 8 Dec 2026). Serving them
 * from Loki's own address keeps one source the updater, the installer and the
 * download page all read.
 *
 * The files sit in a folder on the server, put there by
 * scripts/publish-desktop.sh: the installers and electron-updater's
 * latest*.yml manifests.
 */
import fs from "node:fs";
import path from "node:path";
import artifacts from "@/config/desktop-artifacts.json";

export const DESKTOP_RELEASES_PATH = artifacts.path;

/** The folder on the server; settable for tests and other hosts. */
export function desktopReleasesDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.LOKI_DESKTOP_RELEASES_DIR?.trim() || "/opt/loki/desktop-releases";
}

/** Only names a release can have: a plain file name, no path, no dotfiles. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;
const TYPES: Record<string, string> = {
  ".yml": "text/yaml; charset=utf-8",
  ".AppImage": "application/octet-stream",
  ".deb": "application/vnd.debian.binary-package",
  ".dmg": "application/x-apple-diskimage",
  ".zip": "application/zip",
  ".exe": "application/vnd.microsoft.portable-executable",
  ".blockmap": "application/octet-stream",
};

/** The file's absolute path and type, or null for any name that is not one. */
export function releaseFile(
  name: string,
  dir = desktopReleasesDir(),
): { file: string; type: string; manifest: boolean } | null {
  if (!NAME.test(name) || name.includes("..")) return null;
  const ext = Object.keys(TYPES).find((e) => name.endsWith(e));
  if (!ext) return null;
  const file = path.join(dir, name);
  if (path.dirname(file) !== path.resolve(dir)) return null;
  return { file, type: TYPES[ext], manifest: ext === ".yml" };
}

/**
 * The names to look for, in order, when one is asked for. The installers were
 * called `Fleet-Runner-…` until 0.8.93 and are `Loki-Desktop-…` since. Either
 * name answers with the newest file: a machine whose updater still asks for
 * the old name gets today's release, and a link to the new name works on a
 * server that has only an older release.
 */
const OLD_PREFIX = "Fleet-Runner-";
const NEW_PREFIX = "Loki-Desktop-";
export function releaseNames(name: string): string[] {
  if (name.startsWith(OLD_PREFIX)) return [NEW_PREFIX + name.slice(OLD_PREFIX.length), name];
  if (name.startsWith(NEW_PREFIX)) return [name, OLD_PREFIX + name.slice(NEW_PREFIX.length)];
  return [name];
}

/** The name a download is saved under: never the earlier one. */
export function savedAs(name: string): string {
  return name.startsWith(OLD_PREFIX) ? NEW_PREFIX + name.slice(OLD_PREFIX.length) : name;
}

/** The download page's links: latest installer per kind. */
export const DESKTOP_DOWNLOADS = {
  appImage: `${DESKTOP_RELEASES_PATH}/${artifacts.linux.secondary[0]}`,
  deb: `${DESKTOP_RELEASES_PATH}/${artifacts.linux.primary}`,
} as const;

/** The version the download manifest names, or null when none is published. */
export function publishedDesktopVersion(dir = desktopReleasesDir()): string | null {
  for (const name of [artifacts.linux.manifest, artifacts.mac.manifest, artifacts.win.manifest]) {
    try {
      const text = fs.readFileSync(path.join(dir, name), "utf8");
      const version = /^version:\s*['"]?([0-9]+(?:\.[0-9]+)*)/m.exec(text)?.[1];
      if (version) return version;
    } catch {
      // This platform's manifest is not on this host.
    }
  }
  return null;
}

/** Whether the published version has a macOS build. When a release was built
 *  without macOS, the earlier macOS files stay on the server, so compare
 *  versions before offering or serving macOS installers. */
export function publishedMacDesktop(dir = desktopReleasesDir()): boolean {
  try {
    const text = fs.readFileSync(path.join(dir, artifacts.mac.manifest), "utf8");
    const version = /^version:\s*['"]?([0-9]+(?:\.[0-9]+)*)/m.exec(text)?.[1];
    if (!version || version !== publishedDesktopVersion(dir)) return false;
    return [artifacts.mac.primary, ...artifacts.mac.secondary].every((name) => {
      const st = fs.statSync(path.join(dir, name));
      return st.isFile() && st.size > 0;
    });
  } catch {
    return false;
  }
}

/** A macOS installer from an earlier version than the published release. */
export function staleMacDesktopFile(name: string, dir = desktopReleasesDir()): boolean {
  const mac = artifacts.mac;
  const current = savedAs(name);
  const files = [mac.primary, ...mac.secondary, ...mac.blockmaps];
  return files.includes(current) && !publishedMacDesktop(dir);
}
