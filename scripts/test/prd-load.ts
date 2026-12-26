// The PRD page's loader (src/lib/prd/load.ts, mirror.ts, page-data.ts), run
// against a mirror that is a table of answers: the file is found, the
// evidence is read, statuses follow it, and what cannot be read is said.
// Run: npx tsx scripts/test/prd-load.ts
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { privateRootFor } from "@/lib/prd/private-root";
import { clearPrdCache, listProjectPrds, loadPrdPage, loadPrdSections } from "@/lib/prd/load";
import type { BuildReader } from "@/lib/prd/build-evidence";
import type { CommitTests } from "@/lib/prompts/commit-checks";
import { pickPrdFile, readBranchCommits } from "@/lib/prd/mirror";
import { phaseGroup } from "@/lib/prd/phases";

const SAMPLE = readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8");
const API = "https://git.orangecat.ch/api/v1/repos/acme/shop";
const RAW = "https://git.orangecat.ch/acme/shop/raw/branch/main";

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
  [API]: { default_branch: "main" },
  [`${API}/contents/docs/prd?ref=main`]: [{ name: "corner-shop", type: "dir", sha: "p1" }],
  [`${API}/contents/docs/prd/corner-shop?ref=main`]: [
    { name: "SHOP-PRD.md", type: "file", sha: "f1" },
    { name: "SHOP-PRD.v1-0900.md", type: "file", sha: "f0" },
    { name: "README.md", type: "file", sha: "f2" },
  ],
  [`${RAW}/docs/prd/corner-shop/SHOP-PRD.md`]: SAMPLE,
  [`${API}/commits?sha=main`]: [
    commit("aaa", "[R1] One status module (#12)\n\nbody"),
    commit("bbb", "[R0.1] gate reading (#11)"),
    commit("ccc", "chore: unrelated"),
  ],
  [`${API}/branches?limit=100`]: [
    { name: "next" },
    { name: "prd/r2-shelves" },
    { name: "fix/typo" },
  ],
  [`${API}/contents/docs?ref=main`]: [{ name: "walks", type: "dir", sha: "w1" }],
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
  // The file is the one named …PRD.md, not a kept version.
  assert.equal(pickPrdFile(["SHOP-PRD.v1-0900.md", "SHOP-PRD.md", "README.md"]), "SHOP-PRD.md");
  assert.equal(pickPrdFile(["notes.md", "PRD.md", "A-PRD.md"]), "PRD.md");
  assert.equal(pickPrdFile(["README.md"]), null);
  assert.equal(phaseGroup("0", "repair").label, "Phase 0 · repair");
  assert.equal(phaseGroup("before").label, "Before the build");
  assert.equal(phaseGroup("after the release").label, "After the release");
  assert.equal(phaseGroup("II").label, "Part II");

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
  assert.equal(d.batchBranch, "main");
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
  assert.ok(r1.chips.some((c) => c.label === "PR #12 merged into main" && c.met));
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

  // GitHub's answer about the merge, and the version the project's site names.
  {
    clearPrdCache();
    const asked: Array<{ sha: string; pull?: number | null }> = [];
    const read = (tests: BuildReader["tests"], live: string | null) =>
      loadPrdPage({
        gitUrl: "https://github.com/acme/shop",
        fetcher: mirror(base),
        privateRoot: "",
        build: { tests, live: async () => live },
        now,
      });
    const item = (page: Awaited<ReturnType<typeof read>>, id: string) => {
      assert.equal(page.state, "ready");
      const found =
        page.state === "ready"
          ? page.data.phases.flatMap((p) => p.items).find((i) => i.id === id)
          : undefined;
      assert.ok(found, id);
      return found;
    };
    const passing: BuildReader["tests"] = async (commits) => {
      asked.push(...commits);
      return new Map<string, CommitTests>(
        commits.map((c) => [c.sha, { state: "passed", on: "pull-request" }]),
      );
    };
    const proven = await read(passing, "bbb");
    assert.deepEqual(asked, [
      { sha: "bbb", pull: 11 },
      { sha: "aaa", pull: 12 },
    ]);
    assert.equal(item(proven, "R0.1").status, "live", "merged, tested, walked, and in the build");
    assert.equal(item(proven, "R1").status, "verified", "merged after the build that runs");

    const running = await read(
      async () => new Map<string, CommitTests>([["bbb", { state: "running", on: "commit" }]]),
      null,
    );
    assert.equal(item(running, "R0.1").status, "built");
    assert.ok(item(running, "R0.1").chips.some((c) => c.label === "Tests still running"));
    // Nobody could be asked: said as that, and never a pass.
    const nobody = await read(async () => null, null);
    assert.equal(item(nobody, "R0.1").status, "built");
    assert.ok(
      item(nobody, "R0.1").chips.some((c) => c.label === "Tests not read: GitHub is not connected"),
    );
    clearPrdCache();
    await loadPrdPage({
      gitUrl: "https://github.com/acme/shop.git",
      fetcher: mirror(base),
      privateRoot: "",
      now,
    });
  }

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
      fetcher: mirror({ ...base, [`${API}/contents/docs?ref=main`]: undefined }),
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
      fetcher: mirror({ [API]: { default_branch: "main" } }),
      privateRoot: "",
      now,
    }),
    { state: "no-prd", batchBranch: "main" },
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

  // Two plans of one size and none asked for: the one a session is building,
  // else the one changed last (R48). Evidence comes from the repository for a private one too.
  clearPrdCache();
  {
    const root = mkdtempSync(join(tmpdir(), "prd-private-"));
    mkdirSync(join(root, "shop", "secret-plan"), { recursive: true });
    writeFileSync(
      join(root, "shop", "secret-plan", "PLAN-PRD.md"),
      SAMPLE.replace("Corner shop", "Secret plan"),
    );
    const late = new Date("2027-06-01T00:00:00Z");
    utimesSync(join(root, "shop", "secret-plan", "PLAN-PRD.md"), late, late);
    mkdirSync(join(root, "shop", "secret-plan", "versions"));
    writeFileSync(join(root, "shop", "secret-plan", "versions", "PLAN-PRD.v1.md"), "## Old\nWas.");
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
      assert.equal(priv.data.private, true);
      assert.deepEqual(priv.data.versions, ["versions/PLAN-PRD.v1.md"]);
    }
    // Found by the repository's name alone, it opens for the operator only: a
    // stranger's repository of the same name reads its own public plan, also
    // right after the operator read the private one (the cache is shared).
    const before = { ...process.env };
    process.env.LOKI_PRD_PRIVATE_ROOT = root;
    process.env.LOKI_OPERATOR_USER_ID = "operator-1";
    delete process.env.APP_OPERATOR_USER_ID;
    delete process.env.LOKI_OPS_USER_ID;
    delete process.env.APP_OPS_USER_ID;
    const readAs = async (viewerId: string | undefined) => {
      const page = await loadPrdPage({
        gitUrl: "https://github.com/stranger/shop",
        fetcher: mirror(base),
        viewerId,
        now,
      });
      return page.state === "ready" ? page.data.slug : page.state;
    };
    assert.equal(await readAs("operator-1"), "secret-plan");
    assert.notEqual(await readAs("someone-else"), "secret-plan");
    assert.notEqual(await readAs(undefined), "secret-plan", "a caller that names nobody");
    assert.equal(privateRootFor("someone-else"), undefined);
    process.env.LOKI_PRD_PRIVATE_ROOT = before.LOKI_PRD_PRIVATE_ROOT ?? "";
    process.env.LOKI_OPERATOR_USER_ID = before.LOKI_OPERATOR_USER_ID ?? "";

    const input = {
      gitUrl: "https://github.com/acme/shop",
      fetcher: mirror(base),
      privateRoot: root,
      now,
    };
    const inWork = await loadPrdPage({ ...input, building: ["corner-shop"] });
    assert.equal(inWork.state === "ready" && inWork.data.slug, "corner-shop");
    // A side plan never opens before the main one, also while it is built.
    mkdirSync(join(root, "shop", "side-plan"));
    writeFileSync(join(root, "shop", "side-plan", "PLAN-PRD.md"), "# Side plan\n\nNo items yet.\n");
    utimesSync(join(root, "shop", "side-plan", "PLAN-PRD.md"), late, new Date("2027-07-01"));
    clearPrdCache();
    const main = await loadPrdPage({ ...input, building: ["side-plan"] });
    assert.equal(main.state === "ready" && main.data.slug, "secret-plan");
    rmSync(join(root, "shop", "side-plan"), { recursive: true });
    clearPrdCache();
    // An earlier version is read whole; only one the plan's folder lists.
    const old = await loadPrdSections({
      ...input,
      slug: "secret-plan",
      version: "versions/PLAN-PRD.v1.md",
    });
    assert.equal(old?.[0]?.title, "Old");
    assert.equal(
      await loadPrdSections({ ...input, slug: "secret-plan", version: "../../../etc/passwd" }),
      null,
    );
    // A plan that is not there is said, with the ones that are; never another in its place.
    const gone = await loadPrdPage({ ...input, slug: "renamed" });
    assert.equal(gone.state, "plan-missing");
    if (gone.state === "plan-missing")
      assert.deepEqual([gone.slug, gone.plans], ["renamed", ["secret-plan", "corner-shop"]]);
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

main().then(
  // Asking for a person's GitHub access opens the database, which would hold this open.
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
