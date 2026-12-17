/**
 * Every look a site Loki writes can have (src/lib/sites/looks.ts) is a theme
 * sitekit accepts: readable contrast, known faces. A look that failed here
 * would make every site that picked it fail to save.
 */
import assert from "node:assert/strict";
import { SITE_LOOKS, SITE_LOOK_NAMES, lookOfTheme, lookTheme } from "../../src/lib/sites/looks";
import { checkSiteTheme } from "../../src/lib/sites/version";

let passed = 0;
for (const name of SITE_LOOK_NAMES) {
  const checked = checkSiteTheme(SITE_LOOKS[name].theme);
  assert.ok(
    checked.ok,
    `look "${name}" is refused by sitekit: ${checked.ok ? "" : JSON.stringify(checked.issues)}`,
  );
  assert.equal(
    lookOfTheme(SITE_LOOKS[name].theme),
    name,
    `look "${name}" is found again from its theme`,
  );
  passed++;
}
assert.equal(lookTheme("no-such-look").name, "paper", "an unknown look falls back to paper");
assert.equal(lookTheme("night").name, "night");
console.log(`✓ site looks: ${passed} looks pass sitekit's theme check`);
