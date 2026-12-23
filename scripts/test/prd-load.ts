// The PRD page's loader (src/lib/prd/load.ts, mirror.ts, page-data.ts), run
// against a mirror that is a table of answers: the file is found, the
// evidence is read, statuses follow it, and what cannot be read is said.
// Run: npx tsx scripts/test/prd-load.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearPrdCache, listProjectPrds, loadPrdPage } from "@/lib/prd/load";
import { pickPrdFile, readBranchCommits, readChecks } from "@/lib/prd/mirror";
import { phaseLabel } from "@/lib/prd/page-data";

const SAMPLE = readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8");
const API = "https://git.orangecat.ch/api/v1/repos/acme/shop";
const RAW = "https://git.orangecat.ch/acme/shop/raw/branch/next";

function mirror(table: Record<string, unknown>, calls: string[] = []): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    const key = Object.keys(table).find(
      (k) => url === k || url.startsWith(`${k}&`) || url.startsWith(`${k}?`),
    );
    if (!key || table[key] === undefined) return new Response("not found", { status: 404 });
    const body = table[key];
    return typeof body === "string"
      ? new Response(body, { status: 200 })
      : new Response(JSON.stringify(body), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
  }) as typeof fetch;
}

const commit = (sha: string, message: string) => ({
  sha,
  html_url: `https://git.orangecat.ch/acme/shop/commit/${sha}`,
  commit: { message, committer: { date: "2027-01-04T10:00:00Z" } },
});

const base = {
  [`${API}/branches/next`]: { name: "next" },
  [`${API}/contents/docs/prd?ref=next`]: [{ name: "corner-shop", type: "dir", sha: "p1" }],
  [`${API}/contents/docs/prd/corner-shop?ref=next`]: [
    { name: "SHOP-PRD.md", type: "file", sha: "f1" },
    { name: "SHOP-PRD.v1-0900.md", type: "file", sha: "f0" },
    { name: "README.md", type: "file", sha: "f2" },
  ],
  [`${RAW}/docs/prd/corner-shop/SHOP-PRD.md`]: SAMPLE,
  [`${API}/commits?sha=next`]: [
    commit("aaa", "[R1] One status module (#12)\n\nbody"),
    commit("bbb", "[R0.1] gate reading (#11)"),
    commit("ccc", "chore: unrelated"),
  ],
  [`${API}/branches?limit=100`]: [
    { name: "next" },
    { name: "prd/r2-shelves" },
    { name: "fix/typo" },
  ],
  [`${API}/contents/docs?ref=next`]: [{ name: "walks", type: "dir", sha: "w1" }],
  [`${API}/git/trees/w1`]: {
    tree: [
      { path: "2027-01-shop/R0.1", type: "tree" },
      { path: "2027-01-shop/R0.1/gate.txt", type: "blob" },
      { path: "2027-01-shop/R1/status.txt", type: "blob" },
    ],
  },
  [`${API}/commits/aaa/status`]: { state: "success", total_count: 3 },
  [`${API}/commits/bbb/status`]: { state: "pending", total_count: 0 },
};

async function main() {
  // Only a successful receipt from GitHub Actions on the exact commit counts.
  const sha = "a".repeat(40);
  const checksUrl = `https://api.github.com/repos/bitbaum/loki/commits/${sha}/check-runs`;
  const receipt = {
    name: "PRD test evidence",
    head_sha: sha,
    conclusion: "success",
    app: { id: 15368, slug: "github-actions" },
  };
  assert.deepEqual(
    await readChecks("bitbaum/loki", sha, mirror({ [checksUrl]: { check_runs: [receipt] } })),
    { commit: sha, passed: true },
  );
  assert.equal(
    await readChecks(
      "bitbaum/loki",
      sha,
      mirror({ [checksUrl]: { check_runs: [{ ...receipt, head_sha: "b".repeat(40) }] } }),
    ),
    null,
  );
  assert.equal(
    await readChecks(
      "bitbaum/loki",
      sha,
      mirror({ [checksUrl]: { check_runs: [{ ...receipt, app: { id: 1, slug: "other" } }] } }),
    ),
    null,
  );
  assert.equal(
    await readChecks(
      "bitbaum/loki",
      sha,
      mirror({ [checksUrl]: { check_runs: [{ ...receipt, conclusion: "failure" }] } }),
    ),
    null,
  );

  assert.equal(
    await readChecks("bitbaum/loki", sha, mirror({ [checksUrl]: { check_runs: {} } })),
    null,
  );

  // The file is the one named …PRD.md, not a kept version.
  assert.equal(pickPrdFile(["SHOP-PRD.v1-0900.md", "SHOP-PRD.md", "README.md"]), "SHOP-PRD.md");
  assert.equal(pickPrdFile(["notes.md", "PRD.md", "A-PRD.md"]), "PRD.md");
  assert.equal(pickPrdFile(["README.md"]), null);
  assert.equal(phaseLabel("0", "repair"), "Phase 0 · repair");
  assert.equal(phaseLabel("before", undefined), "Before the build");
  assert.equal(phaseLabel("after the release", undefined), "After the release");
  assert.equal(phaseLabel("II", undefined), "Part II");

  assert.deepEqual(await loadPrdPage({ gitUrl: null }), { state: "no-repository" });

  const plans = await listProjectPrds(
    "https://github.com/acme/shop.git",
    mirror({
      ...base,
      [API]: { default_branch: "main" },
      [`${API}/contents/docs/prd?ref=main`]: [
        { name: "shipping", type: "dir", sha: "p2" },
        { name: "corner-shop", type: "dir", sha: "p1" },
      ],
      [`${API}/contents/docs/prd/shipping?ref=main`]: [{ name: "PRD.md", type: "file", sha: "f3" }],
      [`${API}/contents/docs/prd/corner-shop?ref=main`]: [
        { name: "PRD.md", type: "file", sha: "f1" },
      ],
    }),
    "",
  );
  assert.deepEqual(plans, ["corner-shop", "shipping"]);

  const paged = await readBranchCommits(
    "acme/shop",
    "main",
    mirror({
      [`${API}/commits?sha=main&limit=50&page=1`]: Array.from({ length: 50 }, (_, i) =>
        commit(`page-one-${i}`, "Other work"),
      ),
      [`${API}/commits?sha=main&limit=50&page=2`]: [commit("older", "[R0.0] Align standing files")],
    }),
  );
  assert.equal(paged?.length, 51);
  assert.equal(paged?.at(-1)?.sha, "older");

  clearPrdCache();
  const now = new Date("2027-01-04T12:00:00Z");
  const ready = await loadPrdPage({
    gitUrl: "https://github.com/acme/shop.git",
    fetcher: mirror(base),
    privateRoot: "",
    now,
  });
  assert.equal(ready.state, "ready");
  if (ready.state !== "ready") return;
  const d = ready.data;
  assert.equal(d.slug, "corner-shop");
  assert.equal(d.file, "docs/prd/corner-shop/SHOP-PRD.md");
  assert.equal(d.version, "1.2");
  assert.equal(d.batchBranch, "next");
  assert.deepEqual(
    d.phases.map((p) => [p.label, p.items.map((i) => `${i.id}:${i.status}`)]),
    [
      // R0.1: merged, walk saved, but no check result on its commit.
      // R0.1a: nothing.
      ["Phase 0 · repair", ["R0.1:built", "R0.1a:not-started"]],
      // R1: merged, checks pass, walk saved (no screens, so a record counts).
      // R2: a pushed branch carries it.
      ["Phase 1 · the shop", ["R1:verified", "R2:in-progress"]],
      ["Part II", ["S0:not-started"]],
    ],
  );
  assert.equal(d.verified, 1);
  assert.equal(d.counts.total, 5);
  assert.equal(d.nextItemId, "R0.1a");
  const r1 = d.phases[1].items[0];
  assert.equal(r1.pullRequest?.number, 12);
  assert.ok(r1.chips.some((c) => c.label === "PR #12 merged into next" && c.met));
  assert.ok(r1.chips.some((c) => c.label === "Production build not read" && !c.met));
  const r01 = d.phases[0].items[0];
  assert.ok(r01.chips.some((c) => c.label === "Tests not run on this commit" && !c.met));
  const r2 = d.phases[1].items[1];
  assert.match(r2.reason, /branch prd\/r2-shelves carries this item/);
  // The fixture's own two file problems are carried to the page.
  assert.equal(d.problems.length, 2);

  // In the production build: live. Passing sessions or isLive skips the cache.
  const live = await loadPrdPage({
    gitUrl: "https://github.com/acme/shop",
    fetcher: mirror(base),
    privateRoot: "",
    isLive: (c) => c === "aaa",
    now,
  });
  assert.equal(live.state === "ready" && live.data.phases[1].items[0].status, "live");

  // A second read inside a minute does not call the mirror again.
  {
    const calls: string[] = [];
    const again = await loadPrdPage({
      gitUrl: "https://github.com/acme/shop.git",
      fetcher: mirror(base, calls),
      privateRoot: "",
      now: new Date(now.getTime() + 30_000),
    });
    assert.equal(again.state, "ready");
    assert.equal(calls.length, 0);
  }

  // Walks that cannot be read are said, and nothing is Verified on silence.
  clearPrdCache();
  {
    const noWalks = await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror({ ...base, [`${API}/contents/docs?ref=next`]: undefined }),
      privateRoot: "",
      now,
    });
    assert.equal(noWalks.state, "ready");
    if (noWalks.state === "ready") {
      assert.ok(noWalks.data.problems.includes("The walk folders could not be read."));
      assert.equal(noWalks.data.verified, 0);
    }
  }

  // No PRD folder: the page offers to create one.
  clearPrdCache();
  assert.deepEqual(
    await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror({ [`${API}/branches/next`]: { name: "next" } }),
      privateRoot: "",
      now,
    }),
    { state: "no-prd", batchBranch: "next" },
  );

  // The mirror is down: unreadable, not "no PRD".
  clearPrdCache();
  assert.deepEqual(
    await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror({}),
      privateRoot: "",
      now,
    }),
    { state: "unreadable" },
  );

  // No `next`: the default branch is the batch branch.
  clearPrdCache();
  {
    const onMain = await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror({
        [API]: { default_branch: "main" },
        [`${API}/contents/docs/prd?ref=main`]: [],
      }),
      privateRoot: "",
      now,
    });
    assert.deepEqual(onMain, { state: "no-prd", batchBranch: "main" });
  }

  // A private folder wins over the repository, and evidence still comes from
  // the repository.
  clearPrdCache();
  {
    const root = mkdtempSync(join(tmpdir(), "prd-private-"));
    mkdirSync(join(root, "shop", "secret-plan"), { recursive: true });
    writeFileSync(
      join(root, "shop", "secret-plan", "PLAN-PRD.md"),
      SAMPLE.replace("Corner shop", "Secret plan"),
    );
    const priv = await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror(base),
      privateRoot: root,
      now,
    });
    assert.equal(priv.state, "ready");
    if (priv.state === "ready") {
      assert.equal(priv.data.slug, "secret-plan");
      assert.match(priv.data.title ?? "", /^Secret plan/);
      assert.equal(priv.data.file, "secret-plan/PLAN-PRD.md (private)");
      assert.equal(priv.data.phases[1].items[0].status, "verified");
    }
  }

  // A `next` that lags behind main has no PRD; main does. The page reads the
  // one on main and does not say there is none.
  {
    clearPrdCache();
    const MAIN_RAW = "https://git.orangecat.ch/acme/shop/raw/branch/main";
    const lagging = await loadPrdPage({
      gitUrl: "https://github.com/acme/shop",
      privateRoot: "",
      fetcher: mirror({
        [`${API}/branches/next`]: { name: "next" },
        [API]: { default_branch: "main" },
        [`${API}/contents/docs/prd?ref=main`]: [{ name: "corner-shop", type: "dir", sha: "p1" }],
        [`${API}/contents/docs/prd/corner-shop?ref=main`]: [
          { name: "SHOP-PRD.md", type: "file", sha: "f1" },
        ],
        [`${MAIN_RAW}/docs/prd/corner-shop/SHOP-PRD.md`]: SAMPLE,
      }),
    });
    assert.equal(lagging.state, "ready", JSON.stringify(lagging).slice(0, 200));
  }

  console.log("prd-load: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
