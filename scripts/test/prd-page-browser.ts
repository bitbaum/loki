// The PRD page in a browser (src/components/prd): dark and light, phone and
// desktop, left-to-right and mirrored. It reads its statuses from evidence,
// nothing overflows at 360, what a person taps is at least 44 px, and an item
// opens with the evidence that set its status.
//
// With WALK_DIR set it also saves the walk's pictures there:
//   WALK_DIR=docs/walks/2026-12-redesign/R5 npx tsx scripts/test/prd-page-browser.ts
// Run: npx tsx scripts/test/prd-page-browser.ts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildPrdPage } from "@/lib/prd/page-data";
import { parsePrd } from "@/lib/prd/parse";
import type { PrdEvidence } from "@/lib/prd/status";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";

const prd = parsePrd(fs.readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8"));
const pr = (title: string, mergeCommit: string, number: number) => ({
  number,
  title,
  branch: "",
  base: "next",
  state: "merged" as const,
  draft: false,
  mergeCommit,
  mergedAt: "2027-01-04T10:00:00Z",
  url: `https://git.orangecat.ch/acme/shop/commit/${mergeCommit}`,
});
const evidence: PrdEvidence = {
  pullRequests: [
    pr("[R0.1] gate reading (#11)", "bbb", 11),
    pr("[R1] One status module (#12)", "aaa", 12),
    {
      number: null,
      title: "",
      branch: "prd/r2-shelves",
      base: "next",
      state: "open",
      draft: true,
      mergeCommit: null,
      mergedAt: null,
      url: null,
    },
  ],
  sessions: [
    {
      itemId: "R2",
      tab: "shop~1",
      state: "working",
      heldReason: null,
      aiTool: "Claude Code",
      model: null,
      machine: "Loki Cloud",
      lastProgressAt: null,
      claimedDone: false,
    },
    {
      itemId: "R0.1a",
      tab: "shop~2",
      state: "held",
      heldReason: "swap is over the gate",
      aiTool: "Codex",
      model: null,
      machine: "g-latitudee7470",
      lastProgressAt: null,
      claimedDone: true,
    },
  ],
  walks: { "R0.1": { files: ["gate.txt"] }, R1: { files: ["status.txt"] } },
  tests: { R1: [{ commit: "aaa", passed: true }], "R0.1": [{ commit: "bbb", passed: true }] },
  isLive: (commit) => commit === "bbb",
  batchBranch: "next",
};
const data = buildPrdPage({
  slug: "corner-shop",
  file: "docs/prd/corner-shop/SHOP-PRD.md",
  prd,
  evidence,
  now: new Date("2027-01-04T12:00:00Z"),
});
const untouched = buildPrdPage({
  slug: "corner-shop",
  file: "docs/prd/corner-shop/SHOP-PRD.md",
  prd,
  evidence: { ...evidence, pullRequests: [], sessions: [], walks: {}, tests: {} },
  now: new Date("2027-01-04T12:00:00Z"),
});

const WALK_DIR = process.env.WALK_DIR;
async function shot(page: import("playwright").Page, name: string) {
  if (!WALK_DIR) return;
  fs.mkdirSync(WALK_DIR, { recursive: true });
  await page.screenshot({ path: path.join(WALK_DIR, name), fullPage: true });
}

async function main() {
  const stage = await openStage({
    label: "prd-page",
    entry: `import{PrdView}from'./src/components/prd/PrdView';
            import{PrdTab}from'./src/components/prd/PrdTab';
            window.stage={view:(p)=><PrdView data={p.data}/>,tab:(p)=><PrdTab projectId={p.id} startIn={p.startIn}/>,
              edit:(p)=><PrdView data={p.data} projectId="mine" startIn="shop" onChanged={()=>{window.changed=(window.changed??0)+1}}/>};`,
    routes: {
      "/api/v1/projects/mine/prd/item": { ok: true, item: "R9", kept: true, compared: true },
      "/api/v1/projects/mine/prd/suggestions": { ok: true, answer: "accepted" },
      "/api/v1/projects/mine/prd/proposals": { ok: true, proposals: [] },
      "/api/v1/projects/none/prd": { ok: true, prd: { state: "no-prd", batchBranch: "next" } },
      "/api/v1/projects/norepo/prd": { ok: true, prd: { state: "no-repository" } },
      "/api/v1/projects/down/prd": { ok: true, prd: { state: "unreadable" } },
      "/api/v1/projects/ready/prd": { ok: true, prd: { state: "ready", data } },
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "360-dark", width: 360, height: 800, theme: "dark" },
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "768-dark", width: 768, height: 1024, theme: "dark" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
      { name: "1280-light", width: 1280, height: 800, theme: "light" },
      { name: "1920-dark", width: 1920, height: 1080, theme: "dark" },
      { name: "390-dark-rtl", width: 390, height: 844, theme: "dark", dir: "rtl" },
    ];
    // What was decided stands first until it is in the plan: one press opens
    // the item with the decision's own words, one adds it.
    const decided = [
      {
        key: "aaaa1111",
        title: "The shop opens on Sundays",
        text: "The shop opens on Sundays. Until noon.",
        by: "Claude",
        at: "2026-12-26T09:00:00.000Z",
      },
    ];
    for (const view of views.filter((v) => v.name === "390-dark" || v.name === "1280-light")) {
      const page = await stage.page(view);
      await stage.mount(page, "edit", { data: { ...data, decided } });
      const card = page.locator("[data-prd-decisions]");
      await card.locator("summary").click();
      await shot(page, `prd-decided-${view.name}.png`);
      assert.deepEqual(await smallTapTargets(page, "[data-prd-decisions] button"), []);
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        view.width,
        `${view.name}: a decision does not overflow`,
      );
      await card.getByRole("button", { name: "Put it in the plan" }).click();
      const form = page.getByRole("dialog");
      assert.match(
        await form.locator("textarea").first().inputValue(),
        /Until noon\.\n\n\*\*Decided:\*\* 26 Dec/,
      );
      await form.getByRole("button", { name: "Add it", exact: true }).click();
      await form.waitFor({ state: "detached" });
      await page.close();
    }

    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "view", { data });
      await page.locator(".ui-prd-row").first().waitFor();

      // Statuses as the evidence sets them, in build order.
      const rows = await page
        .locator(".ui-prd-row")
        .evaluateAll((els) =>
          els.map((el) => [
            el.querySelector(".ui-prd-id")?.textContent,
            [...(el.querySelector(".ui-prd-mark")?.classList ?? [])]
              .find((c) => c.startsWith("ui-prd-mark-"))
              ?.replace("ui-prd-mark-", ""),
          ]),
        );
      assert.deepEqual(
        rows,
        [
          ["R0.1", "live"],
          ["R0.1a", "held"],
          ["R1", "verified"],
          ["R2", "in-progress"],
          ["S0", "not-started"],
        ],
        `${view.name}: statuses`,
      );
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        view.width,
        `${view.name}: nothing overflows`,
      );
      assert.deepEqual(
        await smallTapTargets(
          page,
          ".ui-prd-row, .ui-prd-now, .ui-prd-building-item, .ui-prd-building a",
        ),
        [],
        `${view.name}: rows are at least 44 px`,
      );
      // The ring says its counts in words, and draws one arc per item.
      const label = await page.locator(".ui-prd-ring").getAttribute("aria-label");
      assert.match(label ?? "", /^2 of 5 items verified\. 1 seen working live, 0 built/);
      assert.equal(await page.locator(".ui-prd-arc").count(), 5);
      assert.equal(await page.locator(".ui-prd-arc-held").count(), 1);
      // The card a phone reads first names the item being built, its AI tool
      // and its machine by name.
      await shot(page, `prd-${view.name}.png`);
      const now = (await page.locator(".ui-prd-building").first().innerText()).replace(/\s+/g, " ");
      assert.match(now, /R2/);
      assert.match(now, /Claude Code · Loki Cloud/);
      // What waits says why, on the same screen (R50).
      const waits = (await page.locator('.ui-prd-building[data-state="held"]').innerText()).replace(
        /\s+/g,
        " ",
      );
      assert.match(waits, /R0\.1a.*swap is over the gate/);
      await shot(page, `prd-${view.name}.png`);

      if (view.name === "390-dark" || view.name === "1280-dark") {
        // Needs proof: nothing here is built without proof.
        await page.getByRole("button", { name: "Held", exact: true }).click();
        assert.equal(await page.locator(".ui-prd-row").count(), 1);
        await page.getByRole("button", { name: "All", exact: true }).click();

        // An item opens with the evidence that set its status, and the
        // session's own claim is shown as not counted.
        await page.locator(".ui-prd-row", { hasText: "R0.1a" }).click();
        const sheet = page.getByRole("dialog");
        await sheet.waitFor();
        const text = (await sheet.innerText()).replace(/\s+/g, " ");
        assert.match(text, /Held: swap is over the gate/);
        assert.match(text, /Claimed done by the session · not counted/);
        assert.match(text, /Never remove backups/, "the plan's own text is shown");
        assert.match(text, /Codex · g-latitudee7470/);
        await shot(page, `prd-item-${view.name}.png`);
        await page.getByRole("button", { name: "Close" }).click();
        await sheet.waitFor({ state: "detached" });

        // An arc opens the same item.
        await page.locator(".ui-prd-arc-verified").first().dispatchEvent("click");
        await page.getByRole("dialog").waitFor();
        assert.match(await page.getByRole("dialog").innerText(), /R1 · Status module/);
        await page.getByRole("button", { name: "Close" }).click();
      }
      // What is set aside for the owner is said on the page, with its reason
      // (0A.2 step 5): the held item, and that the rest goes on.
      assert.match(
        (await page.locator("#app").innerText()).replace(/\s+/g, " "),
        /Set aside for you: R0\.1a \(swap is over the gate\)\. The rest goes on\./,
        `${view.name}: what is set aside`,
      );
      // ── The visual aids (9A.1, R5.1): each names its question, is drawn
      // from the page's data, and says the same in words ───────────────────
      const visuals = page.locator(".ui-prd-visuals");
      const vis = (await visuals.innerText()).replace(/\s+/g, " ");
      for (const question of [
        "Which machine runs which session?",
        "What happened today?",
        "What is holding an item?",
      ])
        assert.ok(vis.toLowerCase().includes(question.toLowerCase()), `${view.name}: ${question}`);
      // The machine by its own name, with the item, its AI tool and its state.
      assert.match(vis, /Loki Cloud R2 Claude Code · working/);
      assert.match(vis, /g-latitudee7470 R0\.1a Codex · held/);
      // Today, with the recorded time in the owner's zone (10:00 UTC is 11:00).
      assert.match(vis, /11:00 #1[12] merged into next: R/);
      // The words a screen reader gets say the same as the drawing.
      assert.match(
        await visuals.locator(".sr-only").first().innerText(),
        /^Loki Cloud: R2 \(Claude Code, working\)\. g-latitudee7470: R0\.1a \(Codex, held\)\.$/,
      );
      assert.deepEqual(
        await smallTapTargets(page, ".ui-prd-vis-id, .ui-prd-vis-open, .ui-prd-vis-more"),
        [],
        `${view.name}: the visual aids' buttons are at least 44 px`,
      );
      if (WALK_DIR) {
        const dir = path.join(WALK_DIR, "..", "R5.1");
        fs.mkdirSync(dir, { recursive: true });
        await visuals.screenshot({ path: path.join(dir, `visuals-${view.name}.png`) });
      }
      if (view.name === "390-dark" || view.name === "1280-dark") {
        // Each opens full screen, and a tap on an item there opens that item.
        await page
          .getByRole("button", { name: "Open full screen: Which machine runs which session?" })
          .click();
        const full = page.getByRole("dialog");
        await full.waitFor();
        assert.match(
          (await full.innerText()).replace(/\s+/g, " "),
          /From the sessions open on this PRD's items, as their runs recorded them\./,
        );
        if (WALK_DIR)
          await page.screenshot({
            path: path.join(WALK_DIR, "..", "R5.1", `visual-full-${view.name}.png`),
          });
        // Full screen is the screen: the sheet fills the window but its margin.
        const box = await full.boundingBox();
        assert.ok(box && box.width >= view.width - 40, `${view.name}: full width (${box?.width})`);
        if (view.width >= 1024)
          assert.ok(
            box && box.height >= view.height - 40,
            `${view.name}: full height (${box?.height})`,
          );
        await full.getByRole("button", { name: /^R2/ }).click();
        await page.getByRole("dialog").getByText("R2 ·").first().waitFor();
        await page.getByRole("button", { name: "Close" }).click();
        await page.getByRole("dialog").waitFor({ state: "detached" });

        // The rotorelief opens full screen too, and an arc there opens its item.
        await page
          .getByRole("button", { name: "Open full screen: How far along is this?" })
          .click();
        const ring = page.getByRole("dialog");
        await ring.waitFor();
        assert.match(await ring.innerText(), /2 of 5 items verified/);
        assert.equal(await ring.locator(".ui-prd-arc").count(), 5);
        if (WALK_DIR)
          await page.screenshot({
            path: path.join(WALK_DIR, "..", "R5.1", `ring-full-${view.name}.png`),
          });
        await ring.locator(".ui-prd-arc-held").dispatchEvent("click");
        await page.getByRole("dialog").getByText("R0.1a ·").first().waitFor();
        await page.getByRole("button", { name: "Close" }).click();
        await page.getByRole("dialog").waitFor({ state: "detached" });

        // The filter by AI tool: only the items a session of that tool is on.
        await page.getByLabel("AI tool").selectOption("Codex");
        assert.deepEqual(await page.locator(".ui-prd-row .ui-prd-id").allInnerTexts(), ["R0.1a"]);
        await page.getByLabel("AI tool").selectOption("all");
        assert.equal(await page.locator(".ui-prd-row").count(), 5);
      }
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        view.width,
        `${view.name}: nothing overflows with the visual aids`,
      );
      assert.deepEqual(stageErrors(page), [], `${view.name}: no page errors`);
      await page.close();
    }

    // Nothing built yet: the page says so and names the next item.
    {
      const page = await stage.page({ width: 390, height: 844, theme: "dark" });
      await stage.mount(page, "view", { data: untouched });
      await page.locator(".ui-prd-row").first().waitFor();
      const text = (await page.locator(".ui-prd").innerText()).replace(/\s+/g, " ");
      assert.match(text, /nothing built yet/);
      assert.match(await page.locator(".ui-prd-now").innerText(), /Next/i);
      assert.match(await page.locator(".ui-prd-now").innerText(), /R0\.1/);
      await shot(page, "prd-nothing-built-390-dark.png");
      await page.close();
    }

    // The tab's states: each says what is true.
    for (const [id, expected] of [
      ["none", /No plan yet/],
      ["norepo", /What do you want to make\?/],
      ["down", /did not answer/],
      ["ready", /Corner shop/],
    ] as const) {
      const page = await stage.page({ width: 390, height: 844, theme: "dark" });
      await stage.mount(page, "tab", { id });
      await page.getByText(expected).first().waitFor();
      if (id !== "ready") await shot(page, `prd-state-${id}-390-dark.png`);
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }

    // Without code and without a file: the first thing is written down here,
    // and an item of that plan is finished by its owner's word.
    const own = buildPrdPage({
      slug: "in-loki",
      file: "Kept in Loki",
      prd: {
        ...prd,
        title: "Plan",
        version: null,
        versionDate: null,
        decisions: [],
        stopPoints: [],
      },
      evidence: { ...evidence, pullRequests: [], sessions: [], walks: {}, tests: {} },
      published: [
        { sha: "a", title: "feat: a new front page (#7)", date: "2027-01-04T09:00:00Z", url: null },
        {
          sha: "b",
          title: "fix: the bill (#6)",
          items: ["R1"],
          date: "2027-01-03T09:00:00Z",
          url: null,
        },
      ],
      now: new Date("2027-01-04T12:00:00Z"),
    });
    for (const view of views.filter((v) => v.name === "390-dark" || v.name === "1280-light")) {
      const page = await stage.page(view);
      await stage.mount(page, "tab", { id: "norepo", startIn: "shop" });
      await page.getByRole("button", { name: "Write down the first thing" }).click();
      const form = page.getByRole("dialog");
      await form.locator("select").waitFor();
      assert.deepEqual(await form.locator("option").allInnerTexts(), ["Now", "Next", "Later"]);
      await shot(page, `prd-first-thing-${view.name}.png`);
      await page.close();

      const mine = await stage.page(view);
      await stage.mount(mine, "edit", { data: own });
      await mine.locator("[data-outside-plan='1']").getByText("A new front page").waitFor();
      assert.equal(
        await mine.evaluate(() => document.documentElement.scrollWidth),
        view.width,
        `${view.name}: a plan kept in Loki does not overflow`,
      );
      await shot(mine, `prd-in-loki-${view.name}.png`);
      await mine.locator(".ui-prd-row").first().click();
      const sheet = mine.getByRole("dialog");
      await sheet.getByRole("button", { name: "Mark it done" }).scrollIntoViewIfNeeded();
      await shot(mine, `prd-mark-done-${view.name}.png`);
      await sheet.getByRole("button", { name: "Mark it done" }).click();
      await mine.waitForFunction(() => (window as unknown as { changed?: number }).changed === 1);
      assert.deepEqual(stageErrors(mine), []);
      await mine.close();
    }
  } finally {
    await stage.close();
  }
  console.log("prd-page-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
