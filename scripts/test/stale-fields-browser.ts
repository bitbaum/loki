/**
 * The stale-field card on a project's profile, in a real browser (redesign
 * PRD R21.1, "fixing staleness is one click"): the count, the dates, Still
 * true, Update, Remove and Review all. Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R21.1 npx tsx scripts/test/stale-fields-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";
import { staleCountWords, staleFields } from "../../src/lib/context-packet/stale-fields";

const now = Date.parse("2026-12-10T22:40:00Z");
const june = "2026-06-27T12:02:00Z";
const meta = {
  mission: { value: "The personal life operating system.", updatedAt: june },
  repo: { value: "g-but/cockpit", updatedAt: "2026-06-28T09:00:00Z" },
  next_step: { value: "The newsletter and Stripe.", updatedAt: "2026-08-14T10:00:00Z" },
  stack: { value: "Next.js, Postgres", updatedAt: "2026-12-09T10:00:00Z" },
  reviewed_one: {
    value: "Confirmed yesterday.",
    updatedAt: june,
    reviewedAt: "2026-12-09T10:00:00Z",
  },
};
const fields = staleFields(meta, now);
// The rule: June and August fields are stale; a fresh one and a reviewed one are not.
assert.deepEqual(
  fields.map((f) => f.key),
  ["mission", "next_step", "repo"],
);
assert.deepEqual(fields[0]!.dated, { changedAt: june, reviewedAt: null });
assert.equal(staleCountWords(3), "3 fields may be stale");
assert.equal(staleCountWords(1), "1 field may be stale");
assert.deepEqual(staleFields(undefined, now), []);

const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stage = await openStage({
    label: "stale-fields",
    entry: `import{ProjectStaleFields}from'./src/components/projects/ProjectStaleFields';
            window.stage={card:(p)=><ProjectStaleFields projectId="p1" fields={p.fields} now={p.now}/>};`,
    routes: { "/api/projects/p1/attrs": { ok: true, reviewedAt: new Date(now).toISOString() } },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark", timeZone: "Europe/Zurich" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark", timeZone: "America/New_York" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      const sent: Array<{ method: string; body: string | null }> = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/projects/p1/attrs"))
          sent.push({ method: r.method(), body: r.postData() });
      });
      await stage.mount(page, "card", { fields, now });
      await page.getByText("3 fields may be stale").waitFor();
      const text = (await page.locator(".ui-stale").innerText()).replace(/\s+/g, " ");
      // On the reader's own clock, not on one fixed zone.
      const at = view.timeZone === "Europe/Zurich" ? "14:02" : "08:02";
      assert.ok(text.includes(`Mission changed 27 Jun 2026, ${at}; may be stale`), text);
      assert.match(text, /g-but\/cockpit/);
      assert.deepEqual(await smallTapTargets(page, ".ui-stale button"), []);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page
          .locator(".ui-stale")
          .screenshot({ path: path.join(WALK_DIR, `stale-${view.name}.png`) });
      }
      // One click on Still true: the field is reviewed, the count drops.
      await page.getByRole("button", { name: "Still true" }).first().click();
      await page.getByText("2 fields may be stale").waitFor();
      assert.deepEqual(sent[0], { method: "PATCH", body: JSON.stringify({ key: "mission" }) });
      // Update: edit the text and save it.
      await page.getByRole("button", { name: "Update" }).first().click();
      await page.getByRole("textbox").fill("Finish the redesign.");
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText("1 field may be stale").waitFor();
      assert.deepEqual(sent[1], {
        method: "POST",
        body: JSON.stringify({ key: "next_step", value: "Finish the redesign." }),
      });
      // Review all walks them one at a time; the last one clears the count.
      await page.getByRole("button", { name: "Review all" }).click();
      assert.equal(await page.locator(".ui-stale-item").count(), 1);
      await page.getByRole("button", { name: "Remove" }).click();
      await page.getByText("Every field is reviewed").waitFor();
      assert.equal(sent[2]!.method, "DELETE");
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
    console.log("stale-fields-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
