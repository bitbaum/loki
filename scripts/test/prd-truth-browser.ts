/**
 * What R5.6 added to the PRD page, in a real browser with the app's
 * stylesheet: the time on the version line, the build's own status list, the
 * full PRD to read one section at a time, and the "could not be read" state.
 * Fixture data ("Corner shop").
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R5.6 npx tsx scripts/test/prd-truth-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { parsePrd } from "../../src/lib/prd/parse";
import { buildPrdPage } from "../../src/lib/prd/page-data";
import { splitSections } from "../../src/lib/prd/sections";
import type { PrdEvidence } from "../../src/lib/prd/status";

const text = fs
  .readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8")
  .replace(
    /^\*\*Version[^\n]*$/m,
    "**Version 2.3**, 4 Jan 2027, 11:42 Europe/Zurich: the hours page was added.",
  );
const prd = parsePrd(text);
const sections = splitSections(text);
const evidence: PrdEvidence = {
  pullRequests: [
    {
      number: null,
      title: "",
      branch: "build/january",
      base: "next",
      state: "open",
      draft: true,
      mergeCommit: null,
      mergedAt: null,
      url: null,
      carries: prd.items.slice(0, 2).map((i) => i.id),
    },
  ],
  sessions: [],
  walks: {},
  tests: {},
  isLive: () => null,
  batchBranch: "next",
  defaultBranch: "main",
};
const data = buildPrdPage({
  slug: "corner-shop",
  file: "docs/prd/corner-shop/SHOP-PRD.md",
  prd,
  evidence,
  statusLists: [
    {
      branch: "build/january",
      set: "2027-01",
      text: "# What is done\n\n| Item | State |\n|---|---|\n| R1 | Done in code |\n| R2 | Partly |\n",
      url: null,
    },
  ],
  sections: sections.map(({ index, title, level }) => ({ index, title, level })),
  now: new Date("2027-01-04T12:00:00Z"),
});
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  assert.ok(sections.length >= 2, "the fixture PRD has sections to read");
  const stage = await openStage({
    label: "prd-truth",
    entry: `import{PrdView}from'./src/components/prd/PrdView';
            import{PrdTab}from'./src/components/prd/PrdTab';
            window.stage={view:(p)=><PrdView data={p.data} projectId="ready"/>,tab:(p)=><PrdTab projectId={p.id}/>};`,
    routes: {
      "/api/v1/projects/ready/prd?section=0": { ok: true, section: sections[0] },
      "/api/v1/projects/ready/prd?section=1": { ok: true, section: sections[1] },
      "/api/v1/projects/gone/prd": {
        ok: true,
        prd: {
          state: "file-unreadable",
          looked: "the private PRD folder (/srv/prd) is gone or cannot be opened",
        },
      },
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "view", { data });
      await page.locator(".ui-prd-row").first().waitFor();
      // 1. The version with its date and its time.
      assert.equal(
        (await page.locator(".ui-prd-version").innerText()).replace(/\s+/g, " "),
        "PRD · v2.3 · 4 Jan 2027, 11:42",
      );
      // 3. Work in flight is visible, and the build's own list is there as a claim.
      const body = (await page.locator(".ui-prd").innerText()).replace(/\s+/g, " ");
      assert.match(body, /In progress/);
      assert.match(body, /What the build's own list says/i);
      assert.match(
        body,
        /Its own account, not checked, and it changes no status\. From the branch build\/january\./,
      );
      await page.getByText("Read the list").click();
      await page.getByText("Done in code").waitFor();
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(WALK_DIR, `prd-${view.name}.png`),
          fullPage: true,
        });
      }
      // 5. The whole PRD, one section at a time.
      await page.getByRole("button", { name: "Read the full PRD" }).click();
      const sheet = page.getByRole("dialog");
      await sheet
        .getByText(
          sections[0]!.text
            .split("\n")
            .find((l) => l.trim() && !l.startsWith("#") && !l.startsWith("**"))
            ?.slice(0, 20) ?? "Corner",
        )
        .first()
        .waitFor();
      await sheet.getByRole("button", { name: "Next section" }).click();
      await sheet.locator("select").waitFor();
      assert.equal(await sheet.locator("select").inputValue(), "1");
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `prd-full-${view.name}.png`) });
      await page.keyboard.press("Escape");

      // 4. A file that could not be read is said as that.
      await stage.mount(page, "tab", { id: "gone" });
      await page.getByText("The PRD file could not be read").waitFor();
      const gone = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(gone, /the private PRD folder \(\/srv\/prd\) is gone or cannot be opened/);
      assert.match(gone, /That is not the same as having no PRD/);
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `prd-unreadable-${view.name}.png`) });
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("prd-truth-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
