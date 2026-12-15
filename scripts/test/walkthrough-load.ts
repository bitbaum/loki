/**
 * Finding a walkthrough: a `next` branch that lags behind main must not hide a
 * walkthrough that main has, and with no PRD named the page opens on the one
 * that has a walkthrough. Kept changes are laid over the file, newest first.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadWalkthrough, withKeptChanges } from "@/lib/walkthrough/load";
import { WalkthroughSchema } from "@/lib/walkthrough/model";

const file = fs.readFileSync("docs/prd/compute-continuity/WALKTHROUGH.json", "utf8");
const base = WalkthroughSchema.parse(JSON.parse(file));

/** A mirror where `next` exists and is empty, and `main` has two PRDs, one with a walkthrough. */
function mirror(opts: { nextHasFile?: boolean } = {}): typeof fetch {
  return (async (input: RequestInfo | URL) => {
    const url = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const miss = () => new Response("not found", { status: 404 });
    if (url.endsWith("/repos/corner/shop/branches/next")) return json({ name: "next" });
    if (url.endsWith("/repos/corner/shop")) return json({ default_branch: "main" });
    if (url.includes("/contents/docs/prd")) {
      const onMain = /ref=main/.test(url);
      if (/contents\/docs\/prd\?/.test(url) || url.endsWith("/contents/docs/prd"))
        return onMain
          ? json([
              { name: "billing", type: "dir", sha: "a" },
              { name: "compute-continuity", type: "dir", sha: "b" },
            ])
          : miss();
      return onMain ? json([{ name: "PRD.md", type: "file", sha: "c" }]) : miss();
    }
    if (url.includes("/raw/branch/")) {
      const onNext = url.includes("/raw/branch/next/");
      if (url.endsWith("compute-continuity/WALKTHROUGH.json") && (!onNext || opts.nextHasFile))
        return new Response(file, { status: 200 });
      return miss();
    }
    return miss();
  }) as typeof fetch;
}

async function main() {
  const gitUrl = "https://github.com/corner/shop";
  const found = await loadWalkthrough({ gitUrl, fetcher: mirror(), privateRoot: "/nonexistent" });
  assert.equal(found.state, "ok", JSON.stringify(found).slice(0, 200));
  if (found.state === "ok") {
    // Opened on the PRD that has a walkthrough, not on the first by name.
    assert.equal(found.slug, "compute-continuity");
    assert.deepEqual(found.slugs, ["billing", "compute-continuity"]);
    assert.equal(found.walkthrough.paths.length, base.paths.length);
  }
  // A PRD named and without one says so, for that PRD.
  const none = await loadWalkthrough({
    gitUrl,
    slug: "billing",
    fetcher: mirror(),
    privateRoot: "/nonexistent",
  });
  assert.equal(none.state, "none");
  if (none.state === "none") assert.equal(none.slug, "billing");
  assert.equal((await loadWalkthrough({ gitUrl: null })).state, "no-repo");

  // Kept changes: the newest that fits wins; one for a path that left, or that no longer fits, is skipped.
  const first = base.paths[0]!;
  const at = (m: number) => new Date(Date.UTC(2026, 11, 15, 12, m));
  const { walkthrough, changed } = withKeptChanges(base, [
    { pathId: first.id, comment: "older", path: { ...first, title: "Older" }, createdAt: at(1) },
    {
      pathId: first.id,
      comment: "newer",
      path: { ...first, title: "Newer", id: "another-id" },
      createdAt: at(9),
    },
    { pathId: "left-the-file", comment: "gone", path: first, createdAt: at(3) },
    { pathId: base.paths[1]!.id, comment: "broken", path: { title: 1 }, createdAt: at(4) },
  ]);
  assert.equal(walkthrough.paths[0]!.title, "Newer");
  assert.equal(walkthrough.paths[0]!.id, first.id);
  assert.deepEqual(changed[first.id], ["older", "newer"]);
  assert.equal(walkthrough.paths[1], base.paths[1]);
  assert.equal(changed[base.paths[1]!.id], undefined);

  console.log(
    "✓ walkthrough-load: found on main when next lags; opens on the PRD that has one; kept changes laid over",
  );
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
