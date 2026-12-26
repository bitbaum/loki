// A project's Site tab (lib/project-site; redesign PRD 6.4). Pure: it says
// only what the stored walk holds.
import assert from "node:assert/strict";
import { projectSiteView, type SiteReviewFacts, walkTrouble } from "../../src/lib/project-site";

const review = (over: Partial<SiteReviewFacts> = {}): SiteReviewFacts => ({
  id: "r1",
  status: "finished",
  updatedAt: "2026-12-10T20:40:00Z",
  coverage: [
    { url: "https://loki.orangecat.ch/", width: 1280, result: "visited", detail: "" },
    { url: "https://loki.orangecat.ch/", width: 390, result: "visited", detail: "" },
    { url: "https://loki.orangecat.ch/why", width: 1280, result: "visited", detail: "" },
    { url: "https://loki.orangecat.ch/why", width: 390, result: "failed", detail: "timed out" },
    {
      url: "https://loki.orangecat.ch/sign-out",
      width: 1280,
      result: "blocked",
      detail: "ends the session",
    },
  ],
  findings: [
    { id: "f1", title: "Small text on the roadmap", category: "visual", fixRequestedAt: null },
    {
      id: "f2",
      title: "Footer link goes to an old page",
      category: "functional",
      fixRequestedAt: "2026-12-10T20:50:00Z",
    },
  ],
  ...over,
});

// A finished walk: one line per page (two widths are one page, the worse result is said).
{
  const site = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://www.loki.orangecat.ch/",
    review: review(),
  });
  assert.equal(site.address, "loki.orangecat.ch");
  assert.equal(site.headline, "Last walk: 10 Dec 2026, 21:40. 3 pages opened, 2 findings.");
  assert.deepEqual(site.pages, [
    { path: "/", state: "checked", note: "Checked" },
    { path: "/why", state: "failed", note: "Could not be opened: timed out" },
    { path: "/sign-out", state: "blocked", note: "Not opened: ends the session" },
  ]);
  assert.deepEqual(
    site.findings.map((f) => [f.title, f.kind, f.state, f.waits]),
    [
      ["Small text on the roadmap", "How it looks", "Waits for your decision", true],
      ["Footer link goes to an old page", "How it works", "Fix asked for", false],
    ],
  );
  assert.equal(site.action, "Walk through it");
  assert.equal(site.walking, false);
}

// The browser's own errors are never shown as they are (26 Dec 2026: they ran
// across the whole page).
assert.equal(
  walkTrouble("locator.click: Timeout 5000ms exceeded. Call log: - waiting for locator('a')"),
  "something on it did not react in time",
);
assert.equal(walkTrouble("page.waitForURL: Timeout 12000ms exceeded."), "it took too long to open");
assert.equal(
  walkTrouble("page.goto: net::ERR_NAME_NOT_RESOLVED at https://x.example/"),
  "the site did not answer",
);
assert.equal(walkTrouble("ends the session"), "ends the session");
assert.equal(walkTrouble("page.goto: something odd"), "the browser stopped on it");

// When it was walked is on the reader's clock.
assert.equal(
  projectSiteView({ timeZone: "Asia/Tokyo", liveUrl: null, review: review() }).headline,
  "Last walk: 11 Dec 2026, 05:40. 3 pages opened, 2 findings.",
);

// No walk yet: said, and no page is listed as checked.
{
  const site = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://heidi.example/",
    review: null,
  });
  assert.equal(site.headline, "Loki has not walked through this site yet.");
  assert.deepEqual(site.pages, []);
  assert.deepEqual(site.findings, []);
}
// No live address.
{
  const site = projectSiteView({ timeZone: "Europe/Zurich", liveUrl: null, review: null });
  assert.equal(site.address, null);
  assert.equal(site.headline, "This project has no live site yet. Loki can still read its code.");
}
// A walk going on now, a paused one, a failed one.
{
  const running = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://a.example",
    review: review({ status: "running" }),
  });
  assert.equal(running.headline, "Loki is walking through the site now.");
  assert.equal(running.action, "Open the walk");
  assert.equal(running.walking, true);
  const paused = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://a.example",
    review: review({ status: "paused" }),
  });
  assert.equal(paused.headline, "A walk is paused. 3 pages so far, 2 findings.");
  assert.equal(paused.action, "Open the walk");
  const failed = projectSiteView({
    timeZone: "Europe/Zurich",
    liveUrl: "https://a.example",
    review: review({ status: "failed", findings: [], coverage: [review().coverage[0]!] }),
  });
  assert.equal(
    failed.headline,
    "The last walk failed on 10 Dec 2026, 21:40. 1 page was opened, nothing found.",
  );
}
console.log("project-site: ok");
