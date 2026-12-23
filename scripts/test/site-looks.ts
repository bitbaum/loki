/**
 * Every look a site Loki writes can have (src/lib/sites/looks.ts) is a theme
 * sitekit accepts: readable contrast, known faces. A look that failed here
 * would make every site that picked it fail to save.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  SITE_LOOKS,
  SITE_LOOK_NAMES,
  longestWordCss,
  lookOfTheme,
  lookShapeCss,
  lookTheme,
} from "../../src/lib/sites/looks";
import { SITE_CSS, SITE_CSS_SOURCE } from "../../src/lib/sites/render/site-css.generated";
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

// Two businesses in one street must not look like one: no two looks share a shape.
const shapes = SITE_LOOK_NAMES.map((n) => lookShapeCss(SITE_LOOKS[n].theme));
assert.ok(shapes.every(Boolean), "every look has a shape");
assert.equal(new Set(shapes).size, SITE_LOOK_NAMES.length, "every look has its own shape");
assert.equal(lookShapeCss(null), "", "no theme, no shape");

// The headline is sized by its longest word, so a long one is not cut in two.
assert.equal(
  longestWordCss({ sections: [{ kind: "hero", statement: "Physiotherapiepraxis in Oerlikon" }] }),
  ":root{--longest:20}",
);
assert.equal(longestWordCss({ sections: [{ kind: "table" }] }), "", "a page without an opening");

// The served stylesheet is the one site.css says, and sitekit's border classes
// exist in it: without them every line is drawn in the text colour (2026-12-23).
assert.equal(
  SITE_CSS_SOURCE,
  readFileSync(join(import.meta.dirname, "../../src/lib/sites/render/site.css"), "utf8"),
  "site-css.generated.ts is stale: run node scripts/sites/build-site-css.mjs",
);
for (const cls of [".border-subtle", ".border-strong"]) {
  assert.ok(SITE_CSS.includes(`${cls}{`), `${cls} is missing from the site stylesheet`);
}
console.log(`✓ site looks: ${passed} looks pass sitekit's theme check`);
