// A repository our mirror does not hold is read from GitHub as the person
// asking, and what that person's access opened is never shown to another
// (src/lib/prd/source.ts). Pure: both places are tables of answers.
// Run: npx tsx scripts/test/prd-source.ts
import assert from "node:assert/strict";
import { clearPrdCache, listProjectPrds, loadPrdPage } from "@/lib/prd/load";
import { clearSources, linkOnGitHub, onGitHub, sourceOf } from "@/lib/prd/source";

const M = "https://git.orangecat.ch";
const G = "https://api.github.com/repos/ana/cafe";
const NOW = new Date("2027-01-10T10:00:00Z");

/** GitHub as it answers: private repositories only to who may see them. */
function world(options: { private: boolean; mirrorDown?: boolean }) {
  const asked: string[] = [];
  const answers: Record<string, unknown> = {
    [G]: { default_branch: "main", private: options.private },
    [`${G}/branches`]: [{ name: "main", commit: { sha: "aaa" } }],
    [`${G}/commits`]: [
      {
        sha: "aaa",
        html_url: "https://github.com/ana/cafe/commit/aaa",
        commit: { message: "feat: a menu (#2)", committer: { date: "2027-01-09T10:00:00Z" } },
      },
    ],
    "https://raw.githubusercontent.com/ana/cafe/main/ROADMAP.md":
      "## Now\n### Open the doors\n- [ ] A menu\n- [x] A name\n",
  };
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    asked.push(url);
    if (url.startsWith(M)) {
      if (options.mirrorDown) throw new Error("down");
      return new Response("{}", { status: 404 });
    }
    const auth = new Headers(init?.headers).get("authorization");
    const body = url.includes("path=") ? [] : answers[url.split("?")[0]!];
    if (body === undefined || (options.private && auth !== "Bearer ana-may"))
      return new Response("{}", { status: 404 });
    return new Response(typeof body === "string" ? body : JSON.stringify(body));
  }) as typeof fetch;
  return { fetcher, asked };
}
const tokenOf = async (who: string) => (who === "ana" ? "ana-may" : "someone-else");

async function main() {
  // ── The same question, asked of GitHub ────────────────────────────────────
  const api = `${M}/api/v1/repos/ana/cafe`;
  assert.equal(
    onGitHub(`${api}/commits?sha=main&limit=50&page=2&stat=false&verification=false&files=false`)
      .url,
    `${G}/commits?sha=main&page=2&per_page=50`,
  );
  assert.deepEqual(onGitHub(`${api}/raw/docs/walks/a/README.md?ref=main`), {
    url: `${G}/contents/docs/walks/a/README.md?ref=main`,
    raw: true,
  });
  assert.equal(
    onGitHub(`${M}/ana/cafe/raw/branch/feat/x/ROADMAP.md`).url,
    "https://raw.githubusercontent.com/ana/cafe/feat/x/ROADMAP.md",
  );
  assert.equal(
    linkOnGitHub(`${M}/ana/cafe/src/branch/feat/x`),
    "https://github.com/ana/cafe/tree/feat/x",
  );
  assert.equal(
    linkOnGitHub("https://github.com/ana/cafe/pull/2"),
    "https://github.com/ana/cafe/pull/2",
  );

  // ── A public repository of anyone: read, and shared ───────────────────────
  const open = world({ private: false });
  const gitUrl = "https://github.com/ana/cafe";
  clearPrdCache();
  assert.deepEqual(await listProjectPrds(gitUrl, open.fetcher), ["roadmap"]);
  const page = await loadPrdPage({ gitUrl, fetcher: open.fetcher, now: NOW });
  assert.equal(page.state, "ready");
  if (page.state === "ready") {
    assert.deepEqual(
      page.data.phases.flatMap((p) => p.items).map((i) => [i.title, i.status]),
      [
        ["A menu", "not-started"],
        ["A name", "built"],
      ],
    );
    assert.equal(page.data.outside?.outside.length, 1);
  }

  // ── A private one: only who may see it, and nothing is kept for another ───
  const shut = world({ private: true });
  const hers = await sourceOf("ana/cafe", "ana", shut.fetcher, tokenOf);
  assert.equal(hers.scope, "@ana/", "her read is kept under her name");
  assert.ok((await hers.fetcher(`${api}/branches?limit=100&page=1`)).ok);
  const his = await sourceOf("ana/cafe", "ben", shut.fetcher, tokenOf);
  assert.equal((await his.fetcher(`${api}/branches?limit=100&page=1`)).ok, false);
  assert.equal(his.scope, "");
  clearPrdCache();
  assert.equal((await loadPrdPage({ gitUrl, fetcher: shut.fetcher })).state, "unreadable");
  // The person's access goes to GitHub only.
  clearSources();
  let sentTo = "";
  const spy = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (new Headers(init?.headers).get("authorization"))
      sentTo += ` ${new URL(String(input)).host}`;
    return shut.fetcher(input, init);
  }) as typeof fetch;
  const spied = await sourceOf("ana/cafe", "ana", spy, tokenOf);
  await spied.fetcher(`${M}/ana/cafe/raw/branch/main/ROADMAP.md`);
  await spied.fetcher("https://elsewhere.example/x");
  assert.deepEqual([...new Set(sentTo.trim().split(" "))].sort(), [
    "api.github.com",
    "raw.githubusercontent.com",
  ]);

  // ── The mirror down: GitHub answers for it ────────────────────────────────
  clearPrdCache();
  const down = world({ private: false, mirrorDown: true });
  assert.equal((await loadPrdPage({ gitUrl, fetcher: down.fetcher })).state, "ready");
  // What was found out is not asked again, and a person's answer is not another's.
  clearSources();
  const twice = world({ private: true });
  await sourceOf("ana/cafe", "ana", twice.fetcher, tokenOf);
  const asked = twice.asked.length;
  await sourceOf("ana/cafe", "ana", twice.fetcher, tokenOf);
  assert.equal(twice.asked.length, asked);
  await sourceOf("ana/cafe", "ben", twice.fetcher, tokenOf);
  assert.ok(twice.asked.length > asked);
  console.log("prd-source: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
