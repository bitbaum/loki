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

/** The download page's links: latest installer per kind. */
export const DESKTOP_DOWNLOADS = {
  appImage: `${DESKTOP_RELEASES_PATH}/${artifacts.linux.secondary[0]}`,
  deb: `${DESKTOP_RELEASES_PATH}/${artifacts.linux.primary}`,
} as const;
