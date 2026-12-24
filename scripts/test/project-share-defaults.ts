/**
 * A new share leaves out what was built and when; a share that exists keeps
 * what its owner chose (R9.1).
 *
 * Run: npx tsx scripts/test/project-share-defaults.ts
 */
import assert from "node:assert/strict";
import { NEW_SHARE, shareSettings } from "../../src/lib/project-share-settings";

assert.equal(shareSettings({}, null).includeChangelog, false);
assert.equal(shareSettings({ includeChangelog: true }, null).includeChangelog, true);

const existing = { ...NEW_SHARE, includeChangelog: true, includeRepo: true };
assert.deepEqual(shareSettings({ includeRoadmap: false }, existing), {
  ...existing,
  includeRoadmap: false,
});
assert.equal(shareSettings({ includeChangelog: false }, existing).includeChangelog, false);

console.log("✓ project share defaults");
