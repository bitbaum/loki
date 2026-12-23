import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { MOBILE_NAV_ITEMS, SIDEBAR_PLACES, moreSheet } from "../../src/config/navigation";
import { fleetSurfaceHref } from "../../src/lib/fleet-context";
import { isCurrentPath, isProjectPagePath, isProjectWorkspacePath } from "../../src/lib/navigation";

assert.equal(isProjectWorkspacePath("/projects/example"), true);
assert.equal(isProjectWorkspacePath("/projects/example/"), true);
assert.equal(isProjectWorkspacePath("/projects"), false);
assert.equal(isProjectWorkspacePath("/projects/example/watch"), false);
// The top bar stays empty on every page of one project; each names itself.
for (const p of ["/projects/x", "/projects/x/watch", "/projects/x/workbench", "/projects/x/review"])
  assert.equal(isProjectPagePath(p), true, p);
assert.equal(isProjectPagePath("/projects"), false);
assert.equal(isProjectPagePath("/projects/"), false);

// ─── How many things are telling the user where they are? ────────────────────
// Loki ran six navigation surfaces at once: the sidebar, the top bar, the
// Profile/Chat/Control/Terminal strip, the mobile bottom bar, the Menu sheet,
// and the command palette. On a phone at /control, four
// of them were on screen simultaneously and three of them were answering the
// same question.
//
// The rule these tests hold: a navigation surface must carry information the
// others do not. Where it cannot, it does not render.

const here = dirname(fileURLToPath(import.meta.url));
const src = (p: string) => readFileSync(join(here, "..", "..", "src", p), "utf8");

// ─── 1. The project strip is gone ────────────────────────────────────────────
// Profile / Chat / Home / Terminal sat as a row of pills above Terminal and
// Projects. All four are sidebar entries (and three are the phone's bottom
// bar), so the strip said nothing the menu beside it did not; it had already
// been hidden on a phone, on /loki, on Control and on a project's own page,
// one complaint at a time (owner's QA, 2026-12-05: drop it). A link that
// carries the project is still one call away (fleetSurfaceHref), on the
// control that needs it.
assert.equal(
  existsSync(join(here, "..", "..", "src", "components/shell/FleetSurfaceGuide.tsx")),
  false,
  "the Profile/Chat/Home/Terminal strip is back as a component",
);
assert.equal(
  /FleetSurfaceGuide|Project workspace views/.test(src("components/shell/AppShell.tsx")),
  false,
  "the app shell mounts the workspace strip again — it repeats the sidebar above every page",
);
assert.equal(
  /FLEET_SURFACES/.test(src("config/navigation.ts")),
  false,
  "FLEET_SURFACES is back: a second list of the sidebar's own destinations",
);
// What the strip was for still works without it: every project-scoped link
// carries the project, and with none it is the plain sidebar destination.
for (const id of ["profile", "chat", "control", "terminal"] as const) {
  const bare = fleetSurfaceHref(id, null);
  assert.ok(
    SIDEBAR_PLACES.some((i) => i.href === bare),
    `fleetSurfaceHref("${id}", null) = ${bare}, which is not a sidebar destination`,
  );
  assert.notEqual(
    fleetSurfaceHref(id, "printcraft"),
    bare,
    `a "${id}" link must carry the active project, not fall back to the bare route`,
  );
}

// ─── 2. One name for the page on a phone, and one <h1> ──────────────────────
// Until 2026-10-21 the top bar went quiet on the bottom-bar tabs, because the
// page's own heading and the tab already said where you were. The design reset
// (docs/development/design-reset-2026-10.md, rule 1) moved the name to where
// the reference apps keep it: the top bar names EVERY page on a phone, and the
// page does not repeat it (PageTitle is read but not drawn there). So the name
// is said once on screen, and the DOM holds exactly one <h1>: the top bar's
// name is plain text whenever the page draws its own h1.
const topBar = src("components/shell/AppTopBar.tsx");
assert.equal(
  /onBottomBarTab/.test(topBar),
  false,
  "AppTopBar names every page on a phone — it no longer goes quiet on the bottom-bar tabs",
);
assert.ok(
  /useMainHasHeading/.test(topBar) &&
    /<h1/.test(topBar) &&
    /<p className="ui-app-topbar-title/.test(topBar),
  "AppTopBar's name must be an <h1> only when the page in <main> has none (exactly one h1)",
);
const pageTitle = src("components/ui/page-title.tsx");
assert.ok(
  /max-md:sr-only/.test(pageTitle) && !/hidden md:block/.test(pageTitle),
  "PageTitle must stay in the accessibility tree on a phone (sr-only), never display:none",
);
for (const tab of MOBILE_NAV_ITEMS) {
  assert.ok(
    MOBILE_NAV_ITEMS.some((i) => isCurrentPath(tab.href, i.href)),
    `${tab.id} must be recognised as a bottom-bar tab by the same isCurrentPath ` +
      `the bottom bar uses to highlight it`,
  );
}
// And it must still speak where the bottom bar cannot: Menu is not a page, so
// every non-tab destination has no other label on a phone.
const nonTab = SIDEBAR_PLACES.filter((i) => !MOBILE_NAV_ITEMS.some((t) => t.id === i.id));
assert.ok(
  nonTab.length > 0,
  "there must be destinations outside the bottom bar, or the label is dead code",
);
for (const item of nonTab) {
  assert.equal(
    MOBILE_NAV_ITEMS.some((t) => isCurrentPath(item.href, t.href)),
    false,
    `${item.id} is not a bottom-bar tab, so the top bar must still name it`,
  );
}

// ─── 3. The Menu sheet does not repeat the bottom bar either ─────────────────
const sheet = src("components/shell/MobileNavSheet.tsx");
assert.ok(
  /moreSheet\(/.test(sheet),
  "the More sheet draws the one menu config, which leaves out the bottom bar's tabs",
);
for (const row of moreSheet("owner"))
  assert.ok(
    !MOBILE_NAV_ITEMS.some((tab) => tab.href === row.href),
    `${row.id} is a tab of the bottom bar and a row of the More sheet`,
  );
assert.equal(
  /ui-mobile-nav-sheet-footer/.test(sheet),
  false,
  "the Menu sheet must not carry an account footer — AccountMenu in the top bar " +
    "owns Settings, appearance and sign out, on every viewport",
);
// Feedback on Loki's own pages is a top-bar icon (FeedbackLauncher, the
// widget's data-fc-place="host"); the bottom bar keeps asking for the edge tab
// as the fallback for when a page hides the top bar. The sheet repeating it as
// its first row read as one more unexplained thing (owner, 2026-10-19).
assert.ok(
  /data-fc-place="host"/.test(src("components/shell/FeedbackLauncher.tsx")) &&
    /FeedbackLauncher/.test(topBar),
  'the top bar must draw the feedback launcher (data-fc-place="host") on Loki\'s own pages',
);
assert.ok(
  !/data-fc-place="tab"/.test(src("components/shell/MobileNav.tsx")),
  "the bottom bar is only tabs; the feedback launcher lives in the top bar",
);
assert.equal(
  /openFeedback/.test(sheet),
  false,
  "the Menu sheet must not repeat the feedback tab as a row of its own",
);

console.log(
  `✓ nav surfaces: no workspace strip, top bar names every page (${MOBILE_NAV_ITEMS.length} tabs ` +
    `and ${nonTab.length} other destinations) with one h1`,
);
