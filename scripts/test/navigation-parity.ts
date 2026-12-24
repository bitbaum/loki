// Phone navigation is equal to desktop (redesign PRD 4.1, 4.2): every place
// reachable on a computer is reachable on a phone in at most two taps, the two
// menus are one menu with one order, and an old address is redirected only to
// a place that exists.
// Run: npx tsx scripts/test/navigation-parity.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  avatarMenu,
  MOBILE_NAV_ITEMS,
  moreSheet,
  pageNameOf,
  REDIRECTS,
  SIDEBAR_PLACES,
  tapsTo,
  WIRED_REDIRECTS,
  type NavViewer,
} from "@/config/navigation";

// ── The bars ────────────────────────────────────────────────────────────────
assert.deepEqual(
  SIDEBAR_PLACES.map((i) => i.label),
  ["Loki", "Inbox", "Projects", "Terminal", "Compute", "Activity"],
);
assert.deepEqual(
  MOBILE_NAV_ITEMS.map((i) => i.label),
  ["Inbox", "Projects", "Terminal", "Loki"],
  "the phone's bottom bar, before More",
);

// A tab of a place carries the place's name, so no page draws a second title
// under the bar's; a page of its own keeps its own.
assert.equal(pageNameOf("/robots", "Robots"), "Compute");
assert.equal(pageNameOf("/inbox/ideas", "Ideas"), "Inbox");
assert.equal(pageNameOf("/memory", "Memory"), "Memory");
assert.equal(pageNameOf("/robots/r1", "Roomba"), "Roomba");

// ── One menu, one order ─────────────────────────────────────────────────────
assert.deepEqual(
  moreSheet("owner").map((e) => e.label),
  [
    "Compute",
    "Activity",
    "Business",
    "Private area",
    "Settings",
    "Look",
    "Help and report a problem",
    "Sign out",
  ],
);
assert.deepEqual(
  avatarMenu("owner").map((e) => e.label),
  ["Business", "Private area", "Settings", "Look", "Help and report a problem", "Sign out"],
);
for (const viewer of ["owner", "member"] as NavViewer[]) {
  const more = moreSheet(viewer).map((e) => e.id);
  const avatar = avatarMenu(viewer).map((e) => e.id);
  assert.deepEqual(
    more.filter((id) => avatar.includes(id)),
    avatar,
    `${viewer}: the avatar menu is the More sheet without the three sidebar places, same order`,
  );
  assert.deepEqual(
    more.filter((id) => !avatar.includes(id)),
    ["compute", "activity"],
  );
  assert.equal(more.at(-1), "sign-out", "Sign out is last");
}
// A member sees the same menus without Business and without the Private area.
assert.deepEqual(
  moreSheet("member").map((e) => e.id),
  ["compute", "activity", "settings", "look", "help", "sign-out"],
);
// Business exists since R16's first page (/admin): it is drawn for the owner,
// in both menus, and for nobody else. A row that opens nothing is still never
// drawn: an entry with `arrivesWith` is left out of the built menus.
assert.ok(moreSheet("owner", { builtOnly: true }).some((e) => e.id === "business"));
assert.ok(avatarMenu("owner", { builtOnly: true }).some((e) => e.id === "business"));
assert.ok(!moreSheet("member", { builtOnly: true }).some((e) => e.id === "business"));
assert.equal(moreSheet("owner").find((e) => e.id === "business")?.arrivesWith, undefined);
for (const viewer of ["owner", "member"] as const) {
  for (const entry of [
    ...moreSheet(viewer, { builtOnly: true }),
    ...avatarMenu(viewer, { builtOnly: true }),
  ]) {
    assert.equal(entry.arrivesWith, undefined, `${entry.id} is drawn, so its place exists`);
  }
}

// ── Equal: at most two taps on the phone to anywhere desktop reaches ────────
for (const viewer of ["owner", "member"] as NavViewer[]) {
  const { desktop, phone } = tapsTo(viewer);
  for (const href of Object.keys(desktop)) {
    const taps = phone[href];
    assert.ok(
      taps !== undefined,
      `${viewer}: ${href} is reachable on desktop and not on the phone`,
    );
    assert.ok(taps <= 2, `${viewer}: ${href} takes ${taps} taps on the phone`);
  }
  for (const href of Object.keys(phone)) {
    assert.ok(href in desktop, `${viewer}: ${href} is on the phone and not on desktop`);
  }
}
assert.equal(tapsTo("owner").phone["/compute"], 2);
assert.equal(tapsTo("owner").phone["/inbox"], 1);

// ── Redirects ───────────────────────────────────────────────────────────────
const appDir = path.resolve("src/app");
function routeExists(address: string): boolean {
  // A redirect names a parameter as `:id`; the folder is `[id]`.
  const pathname = address.split("?")[0].replace(/:([A-Za-z]+)/g, "[$1]");
  // A page may sit in a route group: (app), (private).
  const groups = ["", ...fs.readdirSync(appDir).filter((d) => /^\(.+\)$/.test(d))];
  return groups.some((group) =>
    ["page.tsx", "route.ts"].some((file) =>
      fs.existsSync(path.join(appDir, group, pathname, file)),
    ),
  );
}
const froms = REDIRECTS.map((r) => r.from);
assert.equal(new Set(froms).size, froms.length, "an old address goes to one place");
for (const row of REDIRECTS) {
  assert.ok(!froms.includes(row.to.split("?")[0]), `${row.from} → ${row.to} is a chain`);
}
for (const row of WIRED_REDIRECTS) {
  assert.ok(routeExists(row.to), `${row.from} is redirected to ${row.to}, which has no page`);
  assert.ok(
    !routeExists(row.from),
    `${row.from} is redirected and still has a page file: delete the page`,
  );
}
// A row that waits names the item it waits for, and its old page is still there.
for (const row of REDIRECTS.filter((r) => r.waitsFor)) {
  assert.match(row.waitsFor ?? "", /^R\d/);
  assert.ok(routeExists(row.from), `${row.from} waits for ${row.waitsFor} but has no page to keep`);
}
// The config the server reads is this table, not a second list.
const nextConfig = fs.readFileSync("next.config.ts", "utf8");
assert.match(nextConfig, /WIRED_REDIRECTS\.map/);
for (const row of WIRED_REDIRECTS) {
  assert.ok(
    !new RegExp(`source: "${row.from}"`).test(nextConfig),
    `${row.from} is written a second time in next.config.ts`,
  );
}
// Signing in with X lands on Loki, not on the old Home.
assert.match(fs.readFileSync("src/app/x-login/complete/page.tsx", "utf8"), /callbackUrl: "\/loki"/);

console.log("navigation-parity: ok");
