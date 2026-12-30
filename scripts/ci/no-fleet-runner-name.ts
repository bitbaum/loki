/**
 * Fail when the earlier internal name is still on something a person sees:
 * the package name, release artifact names, the download page, install docs,
 * and the Linux installer a person runs.
 *
 * Compatibility lines may still name the old package, because an upgrade has
 * to find it: deb Replaces/Conflicts/Provides, the kept updater app id, and
 * the code that reads an old token file or an old user unit.
 *
 * Run: npx tsx scripts/ci/no-fleet-runner-name.ts
 */
import { readFileSync } from "node:fs";

const failures: string[] = [];

function read(path: string): string {
  return readFileSync(path, "utf8");
}

function forbid(path: string, text: string, pattern: RegExp, why: string) {
  if (pattern.test(text)) failures.push(`${path}: ${why}`);
}

const pkg = JSON.parse(read("desktop/package.json")) as {
  name: string;
  build: { appId: string; productName: string; artifactName: string; executableName: string };
};
if (pkg.name !== "loki-desktop") failures.push(`desktop/package.json name is ${pkg.name}`);
if (pkg.build.productName !== "Loki Desktop") failures.push("productName is not Loki Desktop");
if (pkg.build.executableName !== "loki-desktop")
  failures.push("executableName is not loki-desktop");
if (/fleet-runner/i.test(pkg.build.artifactName))
  failures.push("artifactName still says fleet-runner");
if (pkg.build.appId !== "com.loki.fleet-runner") {
  failures.push("appId changed; 0.8.109 installs would not recognise the next update");
}

const release = read(".github/workflows/desktop-release.yml");
forbid(
  ".github/workflows/desktop-release.yml",
  release,
  /name: fleet-runner-/,
  "workflow artifact is still named fleet-runner",
);
if (!release.includes("loki-desktop-v*"))
  failures.push("desktop-release.yml does not accept loki-desktop-v*");

const ci = read(".github/workflows/ci.yml");
if (!ci.includes('tag="loki-desktop-v${version}"'))
  failures.push("ci.yml does not mint loki-desktop-v tags");

const artifacts = read("src/config/desktop-artifacts.json");
forbid(
  "src/config/desktop-artifacts.json",
  artifacts,
  /fleet-runner|Fleet-Runner|FleetRunner/,
  "a published asset name still uses the old name",
);

for (const path of [
  "scripts/install-desktop.sh",
  "scripts/install-loki-desktop.sh",
  "docs/infrastructure/loki-desktop-linux-updates.md",
  "desktop/README.md",
  "src/app/download/page.tsx",
  "src/config/changelog.ts",
]) {
  const text = read(path);
  const lines = text.split("\n");
  lines.forEach((line, i) => {
    if (!/fleet-runner|FleetRunner|Fleet Runner|fleet_runner/.test(line)) return;
    if (/^\s*import /.test(line) || /isFleetRunnerRequest|useInsideFleetRunner/.test(line)) return;
    // Upgrade and compatibility lines have to name what they replace.
    if (path.endsWith("changelog.ts")) {
      if (!/^\s*tag:/.test(line)) failures.push(`${path}:${i + 1}: ${line.trim()}`);
      return;
    }
    if (
      /Replaces|Conflicts|Provides|legacy|earlier|old |Hidden|remove|disable|fleet-runner-v|appId|com\.loki\.fleet-runner|still|upgrade/i.test(
        line,
      )
    )
      return;
    if (path.endsWith("install-desktop.sh") || path.endsWith("install-loki-desktop.sh")) return;
    failures.push(`${path}:${i + 1}: ${line.trim()}`);
  });
}

if (failures.length) {
  console.error(failures.join("\n"));
  process.exit(1);
}
console.log("no-fleet-runner-name: ok");
