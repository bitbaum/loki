/**
 * "Latest" is the version a person can download, everywhere it is said. The
 * changelog's first entry is written before its release is published: on
 * 31 Dec 2026 a machine's page offered 0.8.108 while /download had 0.8.107.
 *
 * Run: npx tsx scripts/test/desktop-latest.ts
 */
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FLEET_RUNNER_RELEASES } from "@/config/changelog";
import { builderBehind, builderHoldsNewWork, builderUpdateNote } from "@/lib/builder-update";
import {
  latestDesktopRelease,
  latestDesktopVersion,
  publishedDesktopReleases,
} from "@/lib/desktop-latest";
import { aboutMachine, type AboutRow } from "@/lib/machines/about";
import { runnerVersionStatus } from "@/lib/runner-version";

const dir = mkdtempSync(join(tmpdir(), "loki-latest-"));
process.env.LOKI_DESKTOP_RELEASES_DIR = dir;
const publish = (version: string) =>
  writeFileSync(join(dir, "latest-linux.yml"), `version: ${version}\nfiles: []\n`);

const [noted, before] = FLEET_RUNNER_RELEASES;
const computer = (runnerVersion: string): AboutRow => ({
  machineId: "aaaaaaaa-1",
  channel: "local",
  name: "laptop",
  displayName: null,
  firstSeenAt: new Date(),
  lastSeenAt: new Date(),
  runnerVersion,
  info: null,
  profile: null,
});
const desktop = (version: string) => aboutMachine(computer(version), Date.now(), true).desktop;
const versionCheck = (version: string) =>
  aboutMachine(computer(version), Date.now(), true).security?.checks.find(
    (c) => c.id === "desktop-version",
  );

try {
  // Nothing published on this host: the notes stand in.
  assert.equal(latestDesktopVersion(), noted!.version);

  // The notes are ahead of what is published: nobody is offered the newer one.
  publish(before!.version);
  assert.deepEqual(latestDesktopRelease(), { version: before!.version, date: before!.date });
  assert.ok(publishedDesktopReleases().every((r) => r.version !== noted!.version));
  assert.deepEqual(desktop(before!.version), {
    version: before!.version,
    latest: before!.version,
    behind: false,
  });
  assert.equal(versionCheck(before!.version)?.status, "good", "no update is offered");
  assert.doesNotMatch(JSON.stringify(versionCheck("0.0.1")), new RegExp(`\\b${noted!.version}\\b`));
  assert.match(versionCheck("0.0.1")!.detail, new RegExp(`\\(${before!.version} is out\\)`));
  assert.equal(builderBehind(`box-${before!.version}`), false);
  assert.equal(builderUpdateNote(`box-${before!.version}`), null);
  assert.equal(
    builderHoldsNewWork(`box-${before!.version}`, Date.parse(noted!.date) + 1),
    false,
    "no work waits for an update that is not published",
  );
  assert.equal(
    runnerVersionStatus(before!.version, publishedDesktopReleases()).state,
    "current",
  );

  // Published: now it is offered.
  publish(noted!.version);
  assert.deepEqual(desktop(before!.version), {
    version: before!.version,
    latest: noted!.version,
    behind: true,
  });
  assert.equal(builderBehind(`box-${before!.version}`), true);

  // Published with no notes yet: still the latest, and no date is made up.
  publish("99.0.0");
  assert.deepEqual(latestDesktopRelease(), { version: "99.0.0", date: null });
  assert.equal(runnerVersionStatus(noted!.version, publishedDesktopReleases()).behindBy, 1);
} finally {
  rmSync(dir, { recursive: true, force: true });
}

// Only the pages and lists that show release notes read the notes.
const NOTES = new Set([
  "src/config/changelog.ts",
  "src/app/releases/page.tsx",
  "src/lib/desktop-latest.ts",
  "src/lib/frontier/run.ts",
]);
const readers = (readdirSync("src", { recursive: true }) as string[])
  .map((f) => `src/${f}`)
  .filter((f) => /\.tsx?$/.test(f) && !NOTES.has(f))
  .filter((f) => /from ["']@\/config\/changelog["']/.test(readFileSync(f, "utf8")));
assert.deepEqual(readers, [], "these read release notes as the latest version");

// The stamp under the logo is handed the published version by the server.
assert.match(readFileSync("src/app/(app)/layout.tsx", "utf8"), /latestVersion=\{latestDesktopVersion\(\)\}/);
assert.match(readFileSync("src/components/shell/BrandVersion.tsx", "utf8"), /`v\$\{latest\}`/);
console.log("✓ desktop-latest: every latest is the published one");
