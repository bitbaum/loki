import assert from "node:assert/strict";
import {
  ACCOUNT_NAV_ITEMS,
  MOBILE_NAV_ITEMS,
  NAV,
  NAV_ITEMS,
  PAGE_GROUPS,
  PRIVATE_NAV_ITEMS,
  SIDEBAR_PLACES,
  SITE_NAV_ITEMS,
  pageGroupOf,
} from "../../src/config/navigation";

// ─── The sidebar is six places ───────────────────────────────────────────────
// The redesign's sidebar (PRD section 4; R134 item 3): one flat list with no
// groups. It had grown to seventeen links under folded headings, several of
// them the same thing twice. A page that is not a place is a tab of one
// (PAGE_GROUPS) or a row of the avatar menu. `control` is the Inbox's key:
// links across the app name it.
const sidebarIds = SIDEBAR_PLACES.map((i) => i.id);
assert.deepEqual(
  sidebarIds,
  ["loki", "control", "projects", "terminal", "compute", "activity"],
  "the sidebar holds the six places, in order",
);
assert.deepEqual(
  SIDEBAR_PLACES.filter((i) => !MOBILE_NAV_ITEMS.includes(i)).map((i) => i.id),
  ["compute", "activity"],
  "Compute and Activity are the two the bottom bar cannot fit",
);

// ─── A tab belongs to one place, and every tab is a real page ────────────────
const tabHrefs = PAGE_GROUPS.flatMap((g) => g.tabs.map((t) => t.href));
assert.equal(new Set(tabHrefs).size, tabHrefs.length, "no page is a tab of two places");
for (const href of tabHrefs)
  assert.ok(
    NAV_ITEMS.some((i) => i.href === href),
    `${href} is a tab, so the palette must find it too`,
  );
for (const group of PAGE_GROUPS.filter((g) => g.title))
  assert.ok(
    SIDEBAR_PLACES.some((i) => i.label === group.title && i.href === group.tabs[0].href),
    `${group.title}'s first tab is the place itself`,
  );
assert.equal(pageGroupOf("/inbox/approvals")?.title, "Inbox");
assert.equal(pageGroupOf("/inbox/studio")?.title, "Inbox");
assert.equal(pageGroupOf("/people/someone"), null, "a page below a tab is not one");

// The sidebar navigates; the account menu acts on the account. An item in both
// is how the sidebar footer quietly became a second settings page.
for (const item of ACCOUNT_NAV_ITEMS) {
  assert.equal(
    sidebarIds.includes(item.id),
    false,
    `${item.id} belongs to the account menu, not the sidebar`,
  );
}

// ─── Marketing pages left the signed-in shell, but stay findable ─────────────
// "Investors" was in the authenticated sidebar. Curating the sidebar must not
// make a page unreachable, so the palette still indexes every one of them.
for (const item of SITE_NAV_ITEMS) {
  assert.equal(
    sidebarIds.includes(item.id),
    false,
    `${item.id} is a public marketing page — not an operator surface`,
  );
  assert.ok(
    NAV_ITEMS.some((i) => i.id === item.id),
    `${item.id} stays in NAV_ITEMS so Cmd-K can still reach it`,
  );
}

// ─── Retired routes are deleted, not hidden ──────────────────────────────────
// `agents` → /control and `atlas` → /projects survived as NAV entries pointing
// at the pages that replaced them. Because NAV_ITEMS is what AppTopBar and
// PageTitle search for "which page am I on?", the first match won: /control
// would have been titled "Agents". The redirect pages reference their TARGETS
// (NAV.control, NAV.projects), so the redirects stay honest without them.
for (const retired of ["agents", "atlas", "duet", "today"]) {
  assert.equal(
    retired in NAV,
    false,
    `${retired} is retired — a nav entry pointing at its own replacement shadows it`,
  );
}

// No two nav items may share an href, for the same reason.
const hrefs = NAV_ITEMS.map((i) => i.href);
assert.equal(
  new Set(hrefs).size,
  hrefs.length,
  "no two nav items share an href — the 'which page am I on?' lookup takes the first match",
);

// ─── Mobile bottom bar mirrors the loop ──────────────────────────────────────
// Home, Projects, Loki, plus More. A tab that is not in a section would mean
// the bar and the sheet describe different products.
assert.deepEqual(
  MOBILE_NAV_ITEMS.map((i) => i.id),
  ["control", "projects", "terminal", "loki"],
  "the bottom bar is Inbox, Projects, Terminal, Loki, and More holds the rest",
);
assert.equal(NAV.control.label, "Inbox", "the first place is called Inbox");
assert.equal(NAV.control.href, "/inbox");
for (const tab of MOBILE_NAV_ITEMS) {
  assert.ok(sidebarIds.includes(tab.id), `${tab.id} is a real sidebar destination`);
}
assert.equal(
  NAV.terminal.label,
  "Terminal",
  "the page of agent sessions is called by the word people look for",
);

// ─── Private zone ────────────────────────────────────────────────────────────
for (const id of ["people", "crew"] as const) {
  assert.ok(
    PRIVATE_NAV_ITEMS.some((i) => i.id === id),
    `${id} stays in the private book`,
  );
  assert.equal(NAV[id].href, `/${id}`, `${id} has its own route`);
}
for (const item of PRIVATE_NAV_ITEMS)
  assert.ok(!sidebarIds.includes(item.id), `${item.id} is reached from the avatar menu`);
// Robots left the private book on 15 Dec 2026, and left the main nav on
// 22 Dec (R134): they are a group on Compute, not a sidebar place.
assert.ok(!PRIVATE_NAV_ITEMS.some((i) => i.id === "robots"), "robots are not behind the PIN");
assert.ok(!SIDEBAR_PLACES.some((i) => i.id === "robots"), "Robots is not a sidebar place");
assert.ok(
  SIDEBAR_PLACES.some((i) => i.id === "compute"),
  "Compute is a sidebar place",
);

console.log("✓ navigation IA tests passed");
