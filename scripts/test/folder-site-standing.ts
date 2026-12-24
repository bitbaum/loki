// A folder site's standing, its ladder and what may be done when (PRD
// compute-continuity R943 to R947). The rules are pure; the second half reads
// the routes for the checks a stranger, a member and the demo must meet.
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  FOLDER_SITE_STEPS,
  factsAfterStep,
  folderSiteLadder,
  folderSiteRefusal,
  folderSiteStanding,
  folderSiteWords,
  readFolderSiteFacts,
  type FolderSiteFacts,
} from "../../src/lib/previews/standing";
import { isArchivedProject, projectListLine } from "../../src/lib/project-list-line";
import { filterProjects, projectIsLive } from "../../src/lib/projects-page-stats";
import type { ProjectGridRow } from "../../src/components/projects/project-grid-row";

const NOW = "2026-12-24T10:00:00.000Z";
const facts = (over: Partial<FolderSiteFacts> = {}) => ({ ...readFolderSiteFacts(null), ...over });
const state = (over: Partial<FolderSiteFacts> = {}, rest = {}) => ({
  facts: facts(over),
  built: true,
  notes: 0,
  hasRepo: false,
  ...rest,
});

// ── What is stored reads back, and nothing else is believed ─────────────────
assert.deepEqual(readFolderSiteFacts({ folderSite: { sentAt: NOW, closedAt: 7, odd: "x" } }), {
  ...facts(),
  sentAt: NOW,
});
assert.deepEqual(readFolderSiteFacts({ previewCode: "x" }), facts());

// ── Where it stands: the furthest true thing, a decision before a sign ──────
assert.equal(folderSiteStanding(state({}, { built: false })), "building");
assert.equal(folderSiteStanding(state()), "built");
assert.equal(folderSiteStanding(state({ sentAt: NOW })), "sent");
assert.equal(folderSiteStanding(state({ sentAt: NOW, openedAt: NOW })), "opened");
assert.equal(folderSiteStanding(state({ openedAt: NOW }, { notes: 2 })), "notes");
assert.equal(folderSiteStanding(state({ publishedAt: NOW }, { notes: 2 })), "yes");
assert.equal(folderSiteStanding(state({ publishedAt: NOW, closedAt: NOW })), "no");
assert.equal(folderSiteWords("notes", 1), "Private · 1 note received");

// ── What may be done when ────────────────────────────────────────────────────
assert.equal(folderSiteRefusal("publish", state()), null);
assert.match(folderSiteRefusal("publish", state({}, { built: false })) ?? "", /still being built/);
assert.match(folderSiteRefusal("domain", state()) ?? "", /online first/);
assert.match(folderSiteRefusal("app", state()) ?? "", /online first/);
assert.equal(folderSiteRefusal("app", state({ publishedAt: NOW })), null);
assert.match(folderSiteRefusal("app", state({ publishedAt: NOW }, { hasRepo: true })) ?? "", /own/);
assert.match(folderSiteRefusal("close", state({}, { hasRepo: true })) ?? "", /its own app/);
for (const step of ["publish", "private", "sent", "domain", "app"] as const)
  assert.match(folderSiteRefusal(step, state({ closedAt: NOW })) ?? "", /closed/, step);
assert.equal(folderSiteRefusal("reopen", state({ closedAt: NOW })), null);

// ── Every step can be undone, and nothing already recorded is lost ──────────
const url = "https://bakery.example/";
const after = (from: Partial<FolderSiteFacts>, ...steps: (typeof FOLDER_SITE_STEPS)[number][]) =>
  steps.reduce(
    (f, step) => ({ ...f, ...factsAfterStep(step, { facts: f, url }, NOW) }),
    facts(from),
  );
assert.deepEqual(after({ sentAt: "earlier" }, "close", "reopen"), facts({ sentAt: "earlier" }));
assert.deepEqual(after({}, "publish", "private"), facts());
assert.equal(after({ publishedAt: "earlier" }, "close", "reopen").publishedAt, "earlier");
assert.equal(after({ sentAt: "earlier" }, "sent").sentAt, "earlier", "the first time is kept");
assert.equal(after({}, "close").address, url, "where to put it back");

// ── The ladder ───────────────────────────────────────────────────────────────
const rungs = (s: ReturnType<typeof state>) => folderSiteLadder(s).rungs.map((r) => r.state);
assert.deepEqual(rungs(state()), ["here", "next", "later", "later"]);
assert.deepEqual(rungs(state({ publishedAt: NOW })), ["done", "here", "next", "later"]);
assert.deepEqual(rungs(state({ publishedAt: NOW, domain: "a.ch" })), [
  "done",
  "done",
  "here",
  "next",
]);
assert.deepEqual(
  rungs(state({ publishedAt: NOW }, { hasRepo: true })),
  ["done", "done", "next", "here"],
  "an app without a domain can still get one; the rung is not called done",
);
assert.equal(folderSiteLadder(state({ closedAt: NOW })).next, null);
assert.ok(folderSiteLadder(state({}, { built: false })).waits, "says why the next step waits");
// The step it offers is always one the server takes.
for (const publishedAt of [null, NOW])
  for (const domain of [null, "a.ch"])
    for (const hasRepo of [false, true]) {
      const s = state({ publishedAt, domain }, { hasRepo });
      const { next } = folderSiteLadder(s);
      const step = next && ({ online: "publish", domain: "domain", app: "app" } as const)[next];
      if (step) assert.equal(folderSiteRefusal(step, s), null, JSON.stringify(s));
    }

// ── The Projects list ────────────────────────────────────────────────────────
const row = (standing: ReturnType<typeof folderSiteStanding>, notes = 0): ProjectGridRow => ({
  id: standing,
  name: standing,
  description: null,
  attrs: {},
  liveUrl: standing === "no" ? null : url,
  siteOk: true,
  folderSite: { standing, notes },
});
assert.equal(projectListLine(row("sent")).text, "Private · Sent, not opened yet");
assert.equal(projectListLine(row("notes", 3)).text, "Private · 3 notes received");
assert.equal(projectListLine(row("no"), { newNotes: 2 }).text, "Not interested · Closed");
assert.ok(isArchivedProject(row("no")) && !isArchivedProject(row("yes")));
assert.ok(projectIsLive(row("yes")) && !projectIsLive(row("built")), "private is not live");
const plain: ProjectGridRow = { id: "p", name: "p", description: null, attrs: {} };
assert.deepEqual(
  filterProjects([plain, row("sent"), row("no")], "", "client-sites")
    .map((p) => p.id)
    .sort(),
  ["no", "sent"],
);

// ── The routes: the owner's session, never a member's, an agent's or the demo's
const read = (p: string) => fs.readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
for (const route of ["folder-site", "folder-site/export"]) {
  const src = read(`src/app/api/projects/[id]/${route}/route.ts`);
  const at = (needle: string) => {
    const i = src.lastIndexOf(needle);
    assert.ok(i > 0, `${route}: ${needle}`);
    return i;
  };
  assert.ok(at("await getSessionUserId()") < at("await denyDemoInHandler("));
  assert.ok(at("await denyDemoInHandler(") < at("await loadFolderSite(userId, id)"));
  assert.ok(!/getApi(User|Actor)|getProjectAccess/.test(src), `${route}: the owner only`);
}
const domain = read("src/app/api/projects/[id]/domain/route.ts");
assert.match(domain, /denyDemoInHandler\(site\.userId/);
const load = read("src/lib/previews/site.ts");
assert.match(load, /owner\?\.userId !== userId/, "a folder has one owner, whoever names its path");
const exportRoute = read("src/app/api/projects/[id]/folder-site/export/route.ts");
assert.match(exportRoute, /github\.source === "user" \? github\.token : null/);

console.log("folder-site-standing: ok");
