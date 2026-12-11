// The PRD page tells the truth (redesign PRD R5.6): the time on the version
// line, a merge on the default branch, work carried by an unmerged branch,
// what is in the production build, a private file that cannot be read, and
// the document's sections. Pure: the mirror is a fake.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parsePrd, versionWhen } from "../../src/lib/prd/parse";
import { liveCheck, mergedFrom, type BranchCommit } from "../../src/lib/prd/mirror";
import { splitSections } from "../../src/lib/prd/sections";
import { statusOf, itemIdsOf, type PrdEvidence } from "../../src/lib/prd/status";
import { clearPrdCache, loadPrdPage, privateFolderProblem } from "../../src/lib/prd/load";

// ── 1. The time ─────────────────────────────────────────────────────────────
assert.equal(versionWhen("10 Dec 2026, 23:32 Europe/Zurich"), "10 Dec 2026, 23:32");
assert.equal(versionWhen("10 Dec 2026, about 15:00 Europe/Zurich"), "10 Dec 2026, 15:00");
assert.equal(versionWhen("10 Dec 2026"), "10 Dec 2026");
assert.equal(versionWhen(null), null);
{
  const prd = parsePrd(
    "# A PRD\n\n**Version 5.9**, 10 Dec 2026, 23:32 Europe/Zurich: version 5.8 plus R5.8.\n",
  );
  assert.equal(prd.version, "5.9");
  assert.equal(versionWhen(prd.versionDate), "10 Dec 2026, 23:32");
}

// ── 2. Live: in the production build, by place among the default branch's commits ──
const commits: BranchCommit[] = [
  { sha: "ccc3", title: "fix(terminal): a restart (#1802)", date: null, url: null },
  { sha: "bbb2", title: "[R5] The PRD page, released alone (#1801)", date: null, url: null },
  { sha: "aaa1", title: "feat(plans): earlier (#1798)", date: null, url: null },
];
{
  const live = liveCheck(commits, "bbb2");
  assert.equal(live("bbb2"), true, "the build's own commit is in it");
  assert.equal(live("aaa1"), true, "an earlier commit is in it");
  assert.equal(live("ccc3"), false, "a later commit is not in it yet");
  assert.equal(live("zzz9"), false, "a commit that is not on the branch is not in it");
  // Unknown is never yes.
  assert.equal(liveCheck(commits, null)("bbb2"), null, "no build reference: not known");
  assert.equal(liveCheck(null, "bbb2")("bbb2"), null, "commits not read: not known");
  assert.equal(liveCheck(commits, "fff0")("bbb2"), null, "the build is not among them: not known");
  // A short reference names the same commit.
  assert.equal(
    liveCheck([{ ...commits[0]!, sha: "ccc3aaaaaaaaaaaa" }], "ccc3aaaa")("ccc3aaaaaaaaaaaa"),
    true,
  );
}

// ── A merge on the default branch counts, and says where ─────────────────────
const item = (id: string) => ({
  id,
  alsoKnownAs: [] as string[],
  title: id,
  phase: "1",
  track: "build" as const,
  needs: [],
  mockups: null,
  tests: null,
  stop: null,
  plan: null,
});
const evidence = (over: Partial<PrdEvidence>): PrdEvidence => ({
  pullRequests: [],
  sessions: [],
  walks: {},
  tests: {},
  isLive: () => null,
  batchBranch: "next",
  defaultBranch: "main",
  ...over,
});
{
  const merged = mergedFrom(commits, "main");
  assert.deepEqual(
    merged.map((m) => [m.number, m.base, m.mergeCommit]),
    [[1801, "main", "bbb2"]],
  );
  const s = statusOf(
    item("R5") as never,
    evidence({ pullRequests: merged, isLive: liveCheck(commits, "ccc3") }),
  );
  assert.equal(s.status, "built", "merged, and proof is still missing");
  assert.ok(s.chips.some((c) => c.label === "PR #1801 merged into main" && c.met));
  // Production runs it: said as a fact of its own, though it is not Live until verified.
  assert.ok(
    s.chips.some((c) => c.kind === "live" && c.met && c.label === "In the production build"),
  );
  assert.match(s.reason, /Merged into main and in the production build\. Proof missing/);

  // Verified and in the build: Live.
  const live = statusOf(
    item("R5") as never,
    evidence({
      pullRequests: merged,
      isLive: liveCheck(commits, "ccc3"),
      tests: { R5: [{ commit: "bbb2", passed: true }] },
      walks: { R5: { files: ["prd-390-dark.png", "prd-1280-dark.png"] } },
    }),
  );
  assert.equal(live.status, "live");
}

// ── 3. Work in flight: a branch carries the items its commits name ──────────
{
  const branch = {
    number: null,
    title: "",
    branch: "fc/3e3e35b2-cb55",
    base: "next",
    state: "open" as const,
    draft: true,
    mergeCommit: null,
    mergedAt: null,
    url: null,
    carries: ["R0.5", "R7", "R12"],
  };
  assert.deepEqual(itemIdsOf(branch).sort(), ["R0.5", "R12", "R7"]);
  const s = statusOf(item("R7") as never, evidence({ pullRequests: [branch] }));
  assert.equal(s.status, "in-progress");
  assert.match(s.reason, /The branch fc\/3e3e35b2-cb55 carries this item and is not merged/);
  // An item no commit names stays not started: nothing is assumed.
  assert.equal(
    statusOf(item("R9") as never, evidence({ pullRequests: [branch] })).status,
    "not-started",
  );
}

// ── 4. A private file that cannot be read is said as that ───────────────────
async function unreadable() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "prd-truth-"));
  try {
    assert.equal(
      privateFolderProblem(undefined, "loki"),
      null,
      "no private folder set: nothing to say",
    );
    assert.equal(
      privateFolderProblem(root, "loki"),
      null,
      "set, and this repository has none there",
    );
    assert.match(
      privateFolderProblem(path.join(root, "gone"), "loki") ?? "",
      /is gone or cannot be opened/,
    );
    fs.mkdirSync(path.join(root, "loki", "loki-redesign"), { recursive: true });
    assert.match(privateFolderProblem(root, "loki") ?? "", /hold no PRD file/);
    fs.writeFileSync(path.join(root, "loki", "loki-redesign", "LOKI-REDESIGN-PRD.md"), "# PRD\n");
    assert.equal(privateFolderProblem(root, "loki"), null);

    // The page: "could not be read", with where it looked; never "no PRD".
    clearPrdCache();
    const fetcher = (async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/branches/next")) return Response.json({ name: "next" });
      return new Response("not found", { status: 404 });
    }) as typeof fetch;
    const page = await loadPrdPage({
      gitUrl: "https://github.com/bitbaum/loki",
      privateRoot: path.join(root, "gone"),
      fetcher,
    });
    assert.equal(page.state, "file-unreadable");
    assert.match(page.state === "file-unreadable" ? page.looked : "", /gone or cannot be opened/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ── 5. The whole PRD, in sections ───────────────────────────────────────────
{
  const sections = splitSections(
    [
      "# The PRD",
      "",
      "**Version 5.9**",
      "",
      "## 1. Goal",
      "Words.",
      "",
      "```",
      "## not a heading, inside code",
      "```",
      "",
      "### 1.1 A part",
      "More.",
      "",
      "## 7. **Machines**",
      "### 7.11 Shared compute",
      "Text.",
    ].join("\n"),
  );
  assert.deepEqual(
    sections.map((s) => [s.index, s.title, s.level]),
    [
      [0, "Opening", 1],
      [1, "1. Goal", 2],
      [2, "7. Machines", 2],
    ],
  );
  assert.match(sections[1]!.text, /## not a heading, inside code/);
  assert.match(sections[2]!.text, /7\.11 Shared compute/, "a sub-section stays with its section");
}

unreadable()
  .then(() => console.log("prd-truth: ok"))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
