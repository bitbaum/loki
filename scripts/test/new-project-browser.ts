/**
 * The "New project" chooser in a real browser with the app's stylesheet
 * (redesign PRD 6.4, sheet `u-new-project-*`, item R9): three doors, each
 * saying what it needs, and the computer by its own name.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R9 npx tsx scripts/test/new-project-browser.ts
 */
import assert from "node:assert/strict";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;

async function chooser(canBuildSite: boolean, hostname: string | null) {
  return openStage({
    label: `new-project-${canBuildSite ? "site" : "plain"}-${hostname ? "named" : "unnamed"}`,
    entry: `import{NewProjectChooser}from'./src/components/projects/NewProjectChooser';
            window.stage={chooser:()=><NewProjectChooser canBuildSite={${canBuildSite}} variant="button"/>};`,
    routes: {
      "/api/v1/status": {
        status: {
          machines: hostname
            ? [{ channel: "local", name: hostname, on: true, takesWork: true, sessions: [] }]
            : [],
          readAt: new Date().toISOString(),
          viewer: "owner",
        },
      },
    },
  });
}

async function main() {
  // An account the fleet does not build sites for: the three doors, no fourth.
  const plain = await chooser(false, "g-latitudee7470");
  if (!plain) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" as const },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" as const },
    ]) {
      const page = await plain.page(view);
      await plain.mount(page, "chooser");
      await page.getByRole("button", { name: "New project" }).click();
      const dialog = page.getByRole("dialog", { name: "New project" });
      await dialog.getByText("g-latitudee7470").waitFor();
      const text = (await dialog.innerText()).replace(/\s+/g, " ");
      // Each door says what it needs, in words that fit a phone's width.
      assert.match(text, /From GitHub Needs GitHub connected/);
      assert.match(text, /A folder on a computer g-latitudee7470 · needs Loki Desktop/);
      assert.match(text, /From scratch Say what to build · nothing to connect/);
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll("[role=dialog] .ui-listrow-secondary-text")]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.textContent),
      );
      assert.deepEqual(cut, [], `${view.name}: no line is cut off`);
      assert.doesNotMatch(text, /Build a site|your computer/i);
      assert.equal(
        await dialog.getByRole("link", { name: /From GitHub/ }).getAttribute("href"),
        "/control/import",
      );
      assert.equal(
        await dialog.getByRole("link", { name: /A folder on a computer/ }).getAttribute("href"),
        "/control/import-local",
      );
      // The whole row is the link or button (its hit area covers the row).
      assert.deepEqual(await smallTapTargets(page, "[role=dialog] .ui-listrow"), []);
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR)
        await page.screenshot({ path: path.join(WALK_DIR, `new-project-${view.name}.png`) });
      // From scratch opens the form that names the project.
      if (view.width === 390) {
        await dialog.getByRole("button", { name: /From scratch/ }).click();
        await page.getByRole("dialog").getByRole("textbox").first().waitFor();
      }
      await page.close();
    }
  } finally {
    await plain.close();
  }

  // An account that may build a site for someone gets that as a fourth row;
  // a computer that reported no name is not given one.
  const site = await chooser(true, null);
  if (!site) return;
  try {
    const page = await site.page({ width: 390, height: 844, theme: "dark" });
    await site.mount(page, "chooser");
    await page.getByRole("button", { name: "New project" }).click();
    const dialog = page.getByRole("dialog", { name: "New project" });
    await dialog.getByText("Build a site for someone").waitFor();
    assert.match(
      (await dialog.innerText()).replace(/\s+/g, " "),
      /A folder on a computer Needs Loki Desktop on that computer/,
    );
  } finally {
    await site.close();
  }
  console.log("new-project-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
