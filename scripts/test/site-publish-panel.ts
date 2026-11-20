// The Website panel's two judgements: what to tell the owner, and where Undo goes.
// Run: npx tsx scripts/test/site-publish-panel.ts
import { siteStatusLine, undoTarget, type DataSiteSummary } from "@/lib/sites/summary";

let pass = 0;
let fail = 0;
const ok = (c: boolean, l: string) => (c ? pass++ : (fail++, console.error(`✗ ${l}`)));

const v = (...ns: number[]) =>
  ns.map((n) => ({ n, note: null, createdAt: "2026-11-20T12:00:00Z" })).reverse();
const site = (o: Partial<DataSiteSummary>): DataSiteSummary => ({
  id: "s",
  slug: "camille",
  state: "published",
  publishedN: 2,
  previewN: 2,
  versions: v(1, 2),
  ...o,
});

ok(
  /Not published yet/.test(
    siteStatusLine(site({ state: "preview", publishedN: null, previewN: 1, versions: v(1) })),
  ),
  "never published",
);
ok(siteStatusLine(site({})) === "Version 2 is public, and it is the latest.", "public and latest");
ok(
  /Version 2 is public\. The preview shows version 3/.test(
    siteStatusLine(site({ previewN: 3, versions: v(1, 2, 3) })),
  ),
  "unpublished changes",
);
ok(
  /^Offline\. Version 2 comes back/.test(siteStatusLine(site({ state: "offline" }))),
  "offline names what comes back",
);
ok(/Not public right now/.test(siteStatusLine(site({ state: "preview" }))), "made private again");
ok(/deleted/.test(siteStatusLine(site({ state: "deleted" }))), "deleted");

ok(undoTarget(site({})) === 1, "undo from v2 goes to v1");
ok(undoTarget(site({ publishedN: 1, versions: v(1) })) === null, "nothing older than v1: no undo");
ok(undoTarget(site({ publishedN: null })) === null, "nothing published: no undo");
ok(
  undoTarget(site({ publishedN: 3, previewN: 4, versions: v(1, 2, 3, 4) })) === 2,
  "undo ignores newer versions",
);
ok(
  undoTarget(site({ publishedN: 2, versions: v(1, 2, 3) })) === 1,
  "after undoing to 2, undo again goes to 1",
);

console.log(`site-publish-panel: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
