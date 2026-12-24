/**
 * Loki Desktop's releases, served by Loki itself (lib/desktop-releases): only
 * release file names are served, nothing outside the folder; the installer
 * reads Loki's address and only ever upgrades; nothing points at the GitHub
 * releases that answer 404 to anyone signed out (8 Dec 2026).
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { DESKTOP_DOWNLOADS, releaseFile, releaseNames, savedAs } from "@/lib/desktop-releases";

const dir = "/srv/releases";
assert.equal(releaseFile("latest-linux.yml", dir)?.file, "/srv/releases/latest-linux.yml");
assert.equal(releaseFile("latest-linux.yml", dir)?.manifest, true);
assert.equal(releaseFile("Loki-Desktop-linux-x86_64.AppImage", dir)?.manifest, false);
for (const bad of ["../etc/passwd", "..", ".env", "a/b.yml", "x.sh", "latest-linux.yml/..", ""])
  assert.equal(releaseFile(bad, dir), null, `refused: ${bad}`);
assert.ok(DESKTOP_DOWNLOADS.appImage.startsWith("/download/desktop/"));

// Either name of an installer answers, the new one first, so an updater that
// still asks for the earlier name gets today's release and never an old file.
assert.deepEqual(releaseNames("Fleet-Runner-linux-amd64.deb"), [
  "Loki-Desktop-linux-amd64.deb",
  "Fleet-Runner-linux-amd64.deb",
]);
assert.deepEqual(releaseNames("Loki-Desktop-win-x64.exe"), [
  "Loki-Desktop-win-x64.exe",
  "Fleet-Runner-win-x64.exe",
]);
assert.deepEqual(releaseNames("latest-linux.yml"), ["latest-linux.yml"]);
assert.equal(savedAs("Fleet-Runner-mac-arm64.dmg"), "Loki-Desktop-mac-arm64.dmg");
assert.ok(DESKTOP_DOWNLOADS.deb.includes("Loki-Desktop-"), "the page links the new name");

// The installer: Loki's address, and "newer" means newer.
const script = fs.readFileSync("scripts/install-fleet-runner.sh", "utf8");
assert.match(
  script,
  /RELEASES_URL="\$\{LOKI_DESKTOP_RELEASES_URL:-https:\/\/loki\.orangecat\.ch\/download\/desktop\}"/,
);
assert.doesNotMatch(script, /github\.com\/\$\{RELEASES_REPO\}|api\.github\.com/);
assert.match(script, /--background/);
assert.match(script, /Restart=on-failure/);
assert.match(script, /Name=Loki Desktop/);
const newer = (a: string, b: string) => {
  const fn = script.slice(
    script.indexOf("newer() {"),
    script.indexOf("}", script.indexOf("newer() {")) + 1,
  );
  try {
    execFileSync("bash", ["-c", `${fn}\nnewer "$1" "$2"`, "_", a, b]);
    return true;
  } catch {
    return false;
  }
};
assert.equal(newer("0.8.77", "0.8.71"), true);
assert.equal(newer("0.8.71", "0.8.77"), false, "never back down");
assert.equal(newer("0.8.77", "0.8.77"), false);
assert.equal(newer("0.8.100", "0.8.99"), true, "numbers, not letters");
// Not installed at all ("none") installs regardless: do_update checks the binary first.

// Nothing a person or the app reads points at GitHub's release pages any more.
const files = [
  "src/config/marketing-content.ts",
  "src/components/public/DesktopDownload.tsx",
  "src/components/control/LiveTerminalPanel.tsx",
  "src/app/releases/page.tsx",
];
for (const f of files)
  assert.doesNotMatch(fs.readFileSync(f, "utf8"), /github\.com\/bitbaum\/loki-releases/, f);
assert.match(
  fs.readFileSync("desktop/src/main/index.ts", "utf8"),
  /provider: 'generic',\s*url: 'https:\/\/loki\.orangecat\.ch\/download\/desktop'/,
);

console.log("✓ desktop-releases: served from Loki, safe names only, upgrade-only, no GitHub links");
