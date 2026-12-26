import { repoForProjectRecords, type RegisterRow } from "../../src/lib/register/build";
// ROADMAP.md / CHANGELOG.md in a project's repository become its canonical
// roadmap and changelog on the fleet map — unless Loki's own rows exist.
import assert from "node:assert/strict";
import {
  parseRoadmapMarkdown,
  parseChangelogMarkdown,
  githubRepoPath,
  recordsFromFiles,
  loadRepoRecords,
  clearRepoRecordsCache,
  repoRecordsSettled,
  plainText,
  readmeLead,
  README_LEAD_MAX,
} from "../../src/lib/register/repo-records";
import { publicRoadmap, publicChangelog, recordSources } from "../../src/lib/register/map";

const ROADMAP = `# Roadmap

One line of lede that the parser ignores.

## Now
### Tenancy on the box
One Linux user per builder account.
Target: 2026-Q4
- [x] Design note
- [ ] Per-account runner service
- [ ] Credential file per tenant

## Next
### One box → a pool
- [ ] Runners on N boxes claim from one queue

## Shipped
### "Watch the fix" walkthrough
`;

const CHANGELOG = `# Changelog

Intro prose is ignored.

## 2026-09-28
### Added
- **Watch the fix.** A [walkthrough](https://loki.orangecat.ch/thoughts/x) on the live page.
  - nested detail is dropped
- Failed rows say *why*.
### Fixed
- The \`Live\` chip is a status, not a link.

## [0.8.0] - 2026-08-14
- The terminal names its agents.
`;

// ---- roadmap ----
{
  const items = parseRoadmapMarkdown(ROADMAP);
  assert.equal(items.length, 3);
  assert.deepEqual(
    items.map((i) => [i.title, i.status, i.progress, i.targetDate]),
    [
      ["Tenancy on the box", "in progress", 33, "2026-Q4"],
      ["One box → a pool", "planned", 0, null],
      ["“Watch the fix” walkthrough".replace(/[“”]/g, '"'), "done", 100, null],
    ],
  );
  assert.equal(items[0].line, "One Linux user per builder account.");
  assert.equal(items[1].line, null);
  assert.deepEqual(items[0].milestones, [
    { title: "Design note", done: true },
    { title: "Per-account runner service", done: false },
    { title: "Credential file per tenant", done: false },
  ]);
  assert.deepEqual(parseRoadmapMarkdown("# Roadmap\n\nNothing yet."), []);
  // A wrapped milestone is one milestone; its continuation is neither lost
  // nor taken for the item's one-liner.
  const wrapped = parseRoadmapMarkdown(
    "## Now\n### Pages\n\n- [x] Anyone may found an organization; founding\n      chooses its profile {#founding}\n- [ ] Retire it; old links redirect into the\n      first organization\n  - [ ] a nested step\n",
  );
  assert.equal(wrapped[0].line, null);
  assert.deepEqual(wrapped[0].milestones, [
    {
      title: "Anyone may found an organization; founding chooses its profile {#founding}",
      done: true,
    },
    { title: "Retire it; old links redirect into the first organization", done: false },
    { title: "a nested step", done: false },
  ]);
}

// ---- changelog ----
{
  const entries = parseChangelogMarkdown(CHANGELOG);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].date, "2026-09-28");
  assert.equal(
    entries[0].done,
    "Watch the fix. A walkthrough (https://loki.orangecat.ch/thoughts/x) on the live page.\nFailed rows say why.\nThe Live chip is a status, not a link.",
  );
  assert.equal(entries[1].date, "2026-08-14", "the [version] - date heading form is accepted");
  assert.equal(plainText("**Bold.** _em_ `code` [t](/x)"), "Bold. em code t");
}

// ---- repo path ----
{
  assert.equal(githubRepoPath("https://github.com/bitbaum/loki.git"), "bitbaum/loki");
  assert.equal(githubRepoPath("git@github.com:bitbaum/loki"), "bitbaum/loki");
  assert.equal(githubRepoPath("https://gitlab.com/x/y"), null);
  assert.equal(githubRepoPath(null), null);
}

// ---- README lead: what the project says it is, as one plain paragraph ----
{
  // Diplodoctor's README, abridged: the heading, a badge, then the lead.
  const diplo = `# Diplodoctor

![ci](https://example/badge.svg)

The health layer of the fleet: an agent that reads a medical report with you,
a person who decides what leaves it. Paste or photograph a **lab report** and
see every value, which ones are outside their printed range. Read it
[without an account](https://diplodoctor.orangecat.ch), in five languages.

## Three kinds of help
`;
  assert.equal(
    readmeLead(diplo),
    "The health layer of the fleet: an agent that reads a medical report with you, a person who decides what leaves it. Paste or photograph a lab report and see every value, which ones are outside their printed range. Read it without an account, in five languages.",
  );
  assert.equal(
    readmeLead(
      "# Heidi\nHelps adults who already speak German understand Zurich German. Live at [heidi.orangecat.ch](https://heidi.orangecat.ch). The product is defined in [HEIDI.md](HEIDI.md); how to work in the repo is in [AGENTS.md](AGENTS.md).\n",
    ),
    "Helps adults who already speak German understand Zurich German. Live at heidi.orangecat.ch.",
    "a heading glued to its paragraph is dropped; sentences pointing at repo docs are for contributors",
  );
  assert.equal(
    readmeLead("Pet care for owners and vets, worldwide. Built with Next.js 16 and Tailwind.\n"),
    "Pet care for owners and vets, worldwide.",
    "the stack sentence is not what the project is",
  );
  assert.equal(
    readmeLead(
      "This is a Next.js project bootstrapped with create-next-app.\n\n## Getting Started\n",
    ),
    null,
    "generator boilerplate is no lead",
  );
  assert.equal(
    readmeLead("# Title\n\n- a list\n- only\n\n```\ncode\n```\n"),
    null,
    "no prose paragraph, no lead",
  );
  assert.equal(readmeLead("Too short.\n"), null);
  // Three READMEs as they were on 2026-12-26, when the map printed their notes.
  assert.equal(
    readmeLead(
      "# Loki\n\n[Try Loki](https://a.b) · [Read the docs](https://a.b/docs)\n\nLoki builds and changes projects with AI agents.\n",
    ),
    "Loki builds and changes projects with AI agents.",
    "a row of links is no description",
  );
  assert.equal(
    readmeLead(
      "# D\n\ncreated_date: 2026-09-10\nlast_modified_date: 2026-12-23\nlast_modified_summary: MODEL may start the chain.\n\nOne health platform, with your own file on your device.\n",
    ),
    "One health platform, with your own file on your device.",
    "notes about the file, a line each",
  );
  assert.equal(
    readmeLead(
      "# S\n\nLast modified: 2026-12-23. Summary: public tools and titles.\n\nHolistic safety for people and the places they live.\n",
    ),
    "Holistic safety for people and the places they live.",
    "the same in one paragraph",
  );
  assert.equal(
    readmeLead(
      "Public product name: **B**. Canonical product repository: `x/b`.\n\nOpen-source investigation of questions and evidence.\n",
    ),
    "Open-source investigation of questions and evidence.",
  );
  const long = readmeLead(
    `${"A sentence that says what this project does for people. ".repeat(20)}\n`,
  )!;
  assert.ok(
    long.length <= README_LEAD_MAX && long.endsWith("."),
    "a long lead is cut at a sentence end",
  );

  const withReadme = recordsFromFiles("bitbaum/diplodoctor", {
    roadmap: null,
    changelog: null,
    readme: diplo,
  });
  assert.match(withReadme.lead ?? "", /^The health layer/);
  assert.equal(withReadme.leadSource, "https://github.com/bitbaum/diplodoctor/blob/HEAD/README.md");
  const without = recordsFromFiles("bitbaum/x", { roadmap: null, changelog: null });
  assert.equal(without.lead, null);
  assert.equal(without.leadSource, null);
}

// ---- the map: rows win, files fill the gap, provenance is published ----
{
  const repo = recordsFromFiles("bitbaum/loki", { roadmap: ROADMAP, changelog: CHANGELOG });
  assert.equal(repo.source.roadmap, "https://github.com/bitbaum/loki/blob/HEAD/ROADMAP.md");

  const fromFiles = publicRoadmap({ goals: [], devLog: [], repo });
  assert.equal(fromFiles.length, 3);
  assert.equal(
    fromFiles[0].source,
    repo.source.roadmap,
    "each item links to the file it came from",
  );
  assert.equal(fromFiles[0].milestones.length, 3);
  assert.equal(fromFiles[0].line, "One Linux user per builder account.");
  assert.equal(publicChangelog({ goals: [], devLog: [], repo })[0].date, "2026-09-28");
  assert.deepEqual(recordSources({ goals: [], devLog: [], repo }), {
    roadmap: "repo",
    changelog: "repo",
    source: repo.source,
  });

  const seeded = [{ title: "Make x development and verification public" }];
  assert.deepEqual(
    publicRoadmap({ goals: seeded, devLog: [], repo }).map((r) => r.title),
    fromFiles.map((r) => r.title),
    "the file wins over goal rows: a seeded placeholder goal is scaffolding, not a roadmap",
  );
  assert.equal(recordSources({ goals: seeded, devLog: [], repo }).roadmap, "repo");
  const empty = recordsFromFiles("bitbaum/x", { roadmap: null, changelog: null });
  assert.deepEqual(
    publicRoadmap({ goals: seeded, devLog: [], repo: empty }).map((r) => r.title),
    seeded.map((g) => g.title),
    "no file → the goal rows are still the record",
  );
  assert.equal(recordSources({ goals: seeded, devLog: [], repo: empty }).roadmap, "goals");
  const log = [{ date: "2026-09-01", done: "from the dev log" }];
  assert.equal(
    publicChangelog({ goals: [], devLog: log, repo })[0].date,
    "2026-09-28",
    "file first",
  );
  assert.equal(
    publicChangelog({ goals: [], devLog: log, repo: empty })[0].done,
    "from the dev log",
  );
  assert.deepEqual(recordSources({ goals: [], devLog: [], repo: null }), {
    roadmap: null,
    changelog: null,
    source: { roadmap: null, changelog: null },
  });
}

async function fetchCases() {
  // ---- fetch: both files in parallel, cached, private/missing → empty, never a throw ----
  {
    clearRepoRecordsCache();
    const calls: string[] = [];
    const fetcher = (async (url: string | URL | Request) => {
      const u = String(url);
      calls.push(u);
      if (u.endsWith("ROADMAP.md")) return new Response(ROADMAP, { status: 200 });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    const first = await loadRepoRecords("https://github.com/bitbaum/loki", fetcher, 1_000);
    assert.equal(first?.roadmap.length, 3);
    assert.deepEqual(first?.changelog, []);
    assert.equal(first?.source.changelog, null, "a 404 is 'not written', not a broken link");
    // GitHub first for all three; the mirror only for the two GitHub did not have.
    assert.equal(calls.length, 5, `three GitHub reads, two mirror retries: ${calls.join(", ")}`);
    assert.equal(
      calls.filter((u) => u.startsWith("https://raw.githubusercontent.com/bitbaum/loki/HEAD/"))
        .length,
      3,
    );
    assert.ok(
      !calls.includes("https://git.orangecat.ch/bitbaum/loki/raw/branch/HEAD/ROADMAP.md"),
      "a file GitHub served is not asked of the mirror",
    );
    assert.equal(first?.lead, null, "a missing README is no lead, not an error");
    const again = await loadRepoRecords("https://github.com/bitbaum/loki", fetcher, 2_000);
    assert.equal(calls.length, 5, "served from cache inside the TTL");
    assert.equal(again, first);
    const thrower = (async () => {
      throw new Error("network down");
    }) as unknown as typeof fetch;
    const down = await loadRepoRecords("https://github.com/bitbaum/other", thrower, 1_000);
    assert.deepEqual(down?.roadmap, []);
    assert.equal(await loadRepoRecords(null, fetcher), null, "no repo → nothing to read");
  }

  // ---- GitHub failing: the mirror answers, and the link says where it was read ----
  {
    clearRepoRecordsCache();
    const fetcher = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.startsWith("https://raw.githubusercontent.com/"))
        return new Response("", { status: 502 });
      if (u.endsWith("ROADMAP.md")) return new Response(ROADMAP, { status: 200 });
      return new Response("", { status: 404 });
    }) as unknown as typeof fetch;
    const viaMirror = await loadRepoRecords("https://github.com/bitbaum/standby", fetcher, 0);
    assert.equal(viaMirror?.roadmap.length, 3, "the standby serves what GitHub could not");
    assert.equal(
      viaMirror?.source.roadmap,
      "https://git.orangecat.ch/bitbaum/standby/src/branch/HEAD/ROADMAP.md",
      "linked where it was actually read",
    );
  }

  // ---- a failed read keeps the last good one and retries soon, not in ten minutes ----
  {
    clearRepoRecordsCache();
    const ok = (async (url: string | URL | Request) =>
      String(url).endsWith("ROADMAP.md")
        ? new Response(ROADMAP, { status: 200 })
        : new Response("", { status: 404 })) as unknown as typeof fetch;
    const good = await loadRepoRecords("https://github.com/bitbaum/loki", ok, 0);
    assert.equal(good?.roadmap.length, 3);
    let slowCalls = 0;
    const slow = (async () => {
      slowCalls += 1;
      throw new DOMException("timed out", "TimeoutError");
    }) as unknown as typeof fetch;
    const afterTtl = 11 * 60 * 1000;
    const stale = await loadRepoRecords("https://github.com/bitbaum/loki", slow, afterTtl);
    assert.equal(stale, good, "past the TTL: the last read is served at once");
    await repoRecordsSettled();
    assert.equal(slowCalls, 6, "and refreshed behind it (GitHub, then the mirror, per file)");
    const kept = await loadRepoRecords("https://github.com/bitbaum/loki", slow, afterTtl + 30_000);
    assert.equal(kept?.roadmap.length, 3, "a timeout is not a deleted ROADMAP.md");
    await repoRecordsSettled();
    assert.equal(slowCalls, 6, "inside the retry window: served the kept read, no new request");
    await loadRepoRecords("https://github.com/bitbaum/loki", slow, afterTtl + 61_000);
    await repoRecordsSettled();
    assert.equal(slowCalls, 12, "retried a minute later, not ten");

    clearRepoRecordsCache();
    const fresh = await loadRepoRecords("https://github.com/bitbaum/never-read", slow, 0);
    assert.deepEqual(fresh?.roadmap, [], "no earlier read: empty, never a throw");
    const status500 = (async () => new Response("", { status: 502 })) as unknown as typeof fetch;
    await loadRepoRecords("https://github.com/bitbaum/never-read", status500, 61_000);
  }

  // ---- a burst of projects reaches the mirror a few requests at a time ----
  {
    clearRepoRecordsCache();
    let open = 0;
    let peak = 0;
    const counted = (async () => {
      open += 1;
      peak = Math.max(peak, open);
      await new Promise((r) => setTimeout(r, 5));
      open -= 1;
      return new Response(ROADMAP, { status: 200 });
    }) as unknown as typeof fetch;
    const repos = Array.from({ length: 20 }, (_, i) => `https://github.com/bitbaum/r${i}`);
    const all = await Promise.all(repos.map((r) => loadRepoRecords(r, counted, 0)));
    assert.ok(all.every((r) => r?.roadmap.length === 3));
    assert.ok(peak <= 6, `at most 6 requests in flight, saw ${peak}`);
    assert.ok(peak >= 2, "still parallel");

    clearRepoRecordsCache();
    let calls = 0;
    const once = (async () => {
      calls += 1;
      return new Response(ROADMAP, { status: 200 });
    }) as unknown as typeof fetch;
    const [a, b] = await Promise.all([
      loadRepoRecords("https://github.com/bitbaum/same", once, 0),
      loadRepoRecords("https://github.com/bitbaum/same", once, 0),
    ]);
    assert.equal(a, b);
    assert.equal(calls, 3, "two callers at once share one read");
  }
}

fetchCases().then(() => console.log("repo-records: ok"));

const registered = [
  {
    slug: "bitbaum",
    name: "bitbaum",
    // The shape the register really carries: a bare name. A full-URL fixture
    // here kept this test green while production resolved every such
    // project to no repository at all.
    repo: "bitbaum",
    loki: { id: "studio-project", liveUrl: null },
  },
] as RegisterRow[];
assert.equal(
  repoForProjectRecords({ id: "studio-project", gitUrl: null }, registered),
  "https://github.com/bitbaum/bitbaum",
);
assert.equal(
  githubRepoPath(repoForProjectRecords({ id: "studio-project", gitUrl: null }, registered)),
  "bitbaum/bitbaum",
  "the fallback must be something loadRepoRecords can read",
);
assert.equal(repoForProjectRecords({ id: "other-tenant-project", gitUrl: null }, registered), null);
assert.equal(
  repoForProjectRecords(
    { id: "studio-project", gitUrl: "https://github.com/bitbaum/loki" },
    registered,
  ),
  "https://github.com/bitbaum/loki",
);
