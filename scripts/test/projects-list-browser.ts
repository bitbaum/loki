/**
 * The Projects list in a real browser with the app's stylesheet (redesign PRD
 * 6.4, item R9): a project that is building says which AI tool builds it and
 * on which machine, by the machine's own name. Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R9 npx tsx scripts/test/projects-list-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();
const H = 3_600_000;
const project = (id: string, name: string, over: Record<string, unknown> = {}) => ({
  id,
  name,
  description: null,
  attrs: {},
  attrMeta: {},
  ...over,
});
const props = {
  projects: [
    project("p1", "Corner shop", { liveUrl: "https://corner.example", siteOk: true }),
    project("p2", "Loki"),
    project("p3", "Field notes"),
    project("p4", "Annushka Wild Spirit Art"),
  ],
  lastDispatchByProject: { p1: ago(26 * H), p2: ago(60_000), p3: ago(2 * 60_000) },
  newNotesByProject: { p1: 2 },
  runNowByProject: { p2: "building", p3: "building" },
  // Loki's run recorded its machine; Field notes' run is from before that was
  // recorded, so only its AI tool is named.
  workingByProject: {
    p2: { aiTool: "Claude Code", machine: "g-latitudee7470" },
    p3: { aiTool: "Grok", machine: null },
  },
};
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "projects-list",
    entry: `import{ProjectsWorkspace}from'./src/components/projects/ProjectsWorkspace';
            window.stage={list:(p)=><ProjectsWorkspace {...p}/>};`,
    routes: {},
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
      { name: "1920-dark", width: 1920, height: 1080, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "list", props);
      // A table with a pane beside it on a computer; rows on a phone.
      const wide = view.width >= 1280;
      const rowClass = wide ? ".ui-ptable-row" : ".ui-listrow";
      const nameClass = wide ? ".ui-ptable-name" : ".ui-listrow-title";
      const list = wide ? page.locator(".ui-ptable") : page.locator("body");
      await list.locator(rowClass).first().waitFor();
      const choose = async (label: string, n: number) => {
        if (wide) return page.getByRole("button", { name: `${label} ${n}`, exact: true }).click();
        await page.getByRole("button", { name: /^Show/ }).click();
        await page.getByRole("option", { name: `${label} (${n})` }).click();
      };
      const rows = (await list.locator(rowClass).allInnerTexts()).map((t) =>
        t.replace(/\s+/g, " "),
      );
      const row = (name: string) => rows.find((r) => r.includes(name)) ?? "";
      assert.match(row("Loki"), /Building now (· )?Claude Code · g-latitudee7470/, view.name);
      // A machine that was not recorded is left out, never filled in.
      assert.match(row("Field notes"), /Building now (· )?Grok(?! ·)/, view.name);
      assert.match(row("Corner shop"), /Needs you: 2 notes/, view.name);
      assert.doesNotMatch(row("Annushka Wild Spirit Art"), /Building now/, view.name);
      // The sheet's filters, with their counts (projects-phone-r3): All,
      // Working, Needs you, Live. The list had "With a problem" for the third.
      if (wide) {
        assert.deepEqual(
          (await page.locator(".ui-projects-pills button").allInnerTexts()).slice(0, 4),
          ["All 4", "Working 2", "Needs you 1", "Live 1"],
          view.name,
        );
      } else {
        await page.getByRole("button", { name: /^Show/ }).click();
        const options = (await page.getByRole("option").allInnerTexts()).map((t) =>
          t.replace(/\s+/g, " ").trim(),
        );
        assert.deepEqual(
          options.slice(0, 4),
          ["All (4)", "Working (2)", "Needs you (1)", "Live (1)"],
          view.name,
        );
        await page.keyboard.press("Escape");
      }
      await choose("Working", 2);
      assert.deepEqual(
        (await list.locator(nameClass).allInnerTexts()).sort(),
        ["Field notes", "Loki"],
        `${view.name}: only what is being built`,
      );
      await choose("Live", 1);
      assert.deepEqual(await list.locator(nameClass).allInnerTexts(), ["Corner shop"]);
      // Back to everything, for the rest of the checks and the picture.
      await choose("All", 4);
      assert.equal(await list.locator(rowClass).count(), 4);
      // No machine is called "Your computer" (the sheet's word is stale).
      assert.ok(!rows.join(" ").includes("Your computer"), view.name);
      if (wide) {
        // A long name fits on one line, and the pane beside says how the
        // project is and offers one way in.
        const name = list.locator(nameClass, { hasText: "Annushka Wild Spirit Art" });
        assert.ok(
          await name.evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
          `${view.name}: a long project name is not cut`,
        );
        await list.locator(rowClass, { hasText: "Field notes" }).click();
        const pane = page.getByTestId("project-pane");
        await pane.getByRole("heading", { name: "Field notes" }).waitFor();
        const text = (await pane.innerText()).replace(/\s+/g, " ");
        assert.match(text, /Building now/);
        assert.match(text, /No goals written yet/);
        await pane.getByRole("link", { name: "Open project" }).waitFor();
        await pane.getByRole("button", { name: "Close" }).click();
        await pane.waitFor({ state: "detached" });
      } else {
        assert.equal(await page.getByTestId("project-pane").count(), 0, view.name);
      }
      // Nothing runs off the side of a phone.
      const sideways = await page.evaluate(
        "document.documentElement.scrollWidth > document.documentElement.clientWidth",
      );
      assert.equal(sideways, false, `${view.name}: no sideways scroll`);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `projects-list-${view.name}.png`) });
      }
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("projects-list-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
