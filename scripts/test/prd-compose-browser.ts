/**
 * Creating and changing a PRD from the PRD tab, in a real browser with the
 * app's stylesheet (redesign PRD 9A.2; items R5.4, R5.7): the empty tab's
 * button, the form, and what is sent to the project's session.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R5.4 npx tsx scripts/test/prd-compose-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { Page } from "playwright";
import { openStage, stageErrors, type StageView } from "./lib/render-fixture";
import { PRD_WORDS_MAX } from "../../src/lib/prd/create";
import { layItemChanges, type KeptChange } from "../../src/lib/prd/item-layer";
import { buildPrdPage } from "../../src/lib/prd/page-data";

const KEPT: KeptChange[] = [
  {
    itemId: "R2",
    kind: "add",
    comment: "Pay in one tap.",
    title: "One tap",
    body: "Pay in one tap.",
    place: { phase: "0", after: "R1" },
    createdAt: new Date("2026-12-23T11:00:00Z"),
  },
];

// A PRD with one item from its file and one this account added.
const PRD = buildPrdPage({
  slug: "corner-shop",
  file: "docs/prd/corner-shop/PRD.md",
  prd: {
    title: "Corner shop",
    version: "1.2",
    versionDate: null,
    items: layItemChanges(
      [
        {
          ...{ id: "R1", alsoKnownAs: [], phase: "0", title: "Open the till", sections: [] },
          ...{ mockups: null, tests: null, stop: null, body: null, order: 0, track: "build" },
        },
      ],
      KEPT,
    ),
    decisions: [],
    stopPoints: [],
    phases: [{ key: "0", title: "the till" }],
    problems: [],
  },
  evidence: {
    pullRequests: [],
    sessions: [],
    walks: {},
    tests: {},
    isLive: () => null,
    batchBranch: "next",
  },
  own: KEPT,
  now: new Date("2026-12-23T12:00:00Z"),
});

const WALK_DIR = process.env.WALK_DIR;
const shot = async (page: Page, name: string) => {
  if (!WALK_DIR) return;
  fs.mkdirSync(WALK_DIR, { recursive: true });
  // A button that just became usable is still fading in: a picture taken at
  // once shows it half grey, which reads as disabled.
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(WALK_DIR, name) });
};

async function main() {
  const stage = await openStage({
    label: "prd-compose",
    entry: `import{PrdTab}from'./src/components/prd/PrdTab';
            import{PrdCompose}from'./src/components/prd/PrdCompose';
            import{PrdView}from'./src/components/prd/PrdView';
            import{ItemProof}from'./src/components/control-view/ItemProof';
            window.stage={proof:(p)=><ItemProof projectId="shop" slug="corner-shop" item={p.item} onChecked={()=>{}}/>,items:(p)=><PrdView data={p.data} projectId={p.project??"shop"} startIn="corner-shop" onChanged={()=>{document.body.dataset.reads=String(Number(document.body.dataset.reads??0)+1)}}/>,
              tab:(p)=><PrdTab projectId={p.id} startIn={p.startIn}/>,
              change:(p)=><PrdCompose mode={p.mode} tab="corner-shop" batchBranch="next" onClose={()=>{}}/>};`,
    routes: {
      "/api/v1/projects/none/prd": { ok: true, prd: { state: "no-prd", batchBranch: "next" } },
      "/api/v1/projects/shop/prd/live?slug=corner-shop": {
        checks: [
          {
            ...{ id: "c1", item: "R1", ok: true, seenBy: "loki", commit: null },
            ...{ notes: ["The till opened."], pictures: ["phone"], at: "2026-12-23T10:00:00Z" },
          },
          {
            ...{ id: "c2", item: "R9", ok: false, seenBy: "person", commit: null },
            ...{ notes: ["Of another item."], pictures: [], at: "2026-12-23T09:00:00Z" },
          },
        ],
      },
      "/api/v1/projects/shop/prd/item": { ok: true, item: "R3", kept: true },
      "/api/v1/projects/known/prd/item": {
        ok: true,
        kept: false,
        match: { kind: "same", id: "R1", title: "Open the till", why: "Both open the till." },
      },
      "/api/inject": { ok: true, openUrl: "/terminal?source=cloud&tab=corner-shop~aabbccdd" },
      "/api/terminal/launch-options?project=corner-shop": {
        machines: [
          {
            id: "cloud",
            name: "Loki Cloud",
            disabledReason: null,
            tools: [
              {
                id: "codex",
                label: "Codex",
                state: "ready",
                startable: true,
                models: ["example-model"],
              },
              {
                id: "claude",
                label: "Claude Code",
                state: "out_of_limit",
                reason: "Out of weekly limit.",
                startable: false,
                models: [],
              },
            ],
          },
        ],
      },
      "/api/control/tab-inject": {
        ok: true,
        mode: "queued",
        openUrl: "/terminal?source=cloud&tab=corner-shop",
      },
    },
  });
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      // ── Someone who may not start work is offered nothing ──────────────────
      {
        const page = await stage.page(view);
        await stage.mount(page, "tab", { id: "none", startIn: null });
        await page.getByText("No plan yet").waitFor();
        assert.equal(await page.getByRole("button", { name: "Create a PRD" }).count(), 0);
        await page.close();
      }
      // ── Create ────────────────────────────────────────────────────────────
      const page = await stage.page(view);
      const sent: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) sent.push(r.postData() ?? "");
      });
      await stage.mount(page, "tab", { id: "none", startIn: "corner-shop" });
      await page.getByRole("button", { name: "Create a PRD" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      const start = dialog.getByRole("button", { name: "Start writing it" });
      assert.equal(await start.isDisabled(), true, "nothing to send yet");
      await dialog.getByLabel("What the PRD is for").fill("A checkout that takes one tap");
      assert.equal(await start.isDisabled(), true, "a title alone is not the person's words");
      const words = "People should pay in one tap.\nNo account. It must work on a phone.";
      await dialog.getByLabel("In your own words").fill(words);
      assert.equal(await start.isDisabled(), false);
      // What it means is said before the button: a draft, nothing merged, nothing built.
      assert.match(
        (await dialog.innerText()).replace(/\s+/g, " "),
        /Your words go into the PRD as you wrote them, with the time\. .*It arrives as a draft pull request into next; nothing is merged, and nothing is built\./,
      );
      // The field takes no more than is sent whole.
      assert.equal(
        await dialog.getByLabel("In your own words").getAttribute("maxlength"),
        String(PRD_WORDS_MAX),
      );
      if (view.width < 768)
        for (const control of await dialog.locator("button, input, select").all()) {
          const box = await control.boundingBox();
          // Measured while the sheet slides, 44 px can read as 43.99997.
          const height = Math.round((box?.height ?? 0) * 10) / 10;
          assert.ok(
            height >= 44,
            `${view.name}: under 44 px high (${height}): ${await control.evaluate((el) => el.outerHTML.slice(0, 160))}`,
          );
        }
      assert.equal(
        await page.evaluate(
          "document.documentElement.scrollWidth > document.documentElement.clientWidth",
        ),
        false,
        `${view.name}: no sideways scroll`,
      );
      await shot(page, `create-${view.name}.png`);
      await start.click();
      await dialog.getByText("A session is writing the PRD.").waitFor();
      assert.equal(
        await dialog.getByRole("link", { name: "Watch it in the Terminal" }).getAttribute("href"),
        "/terminal?source=cloud&tab=corner-shop",
      );
      const body = JSON.parse(sent[0]!) as {
        tab: string;
        prompt: string;
        title: string;
        prd?: unknown;
      };
      assert.equal(body.tab, "corner-shop");
      assert.equal(body.title, "PRD: A checkout that takes one tap");
      assert.equal(
        body.prd,
        undefined,
        "writing a PRD is not the build of an item: the watchdog does not resume it",
      );
      assert.ok(
        body.prompt.includes(
          "> People should pay in one tap.\n> No account. It must work on a phone.",
        ),
      );
      assert.match(body.prompt, /Save it as docs\/prd\/a-checkout-that-takes-one-tap\/PRD\.md/);
      assert.ok(body.prompt.length <= 4000);
      await shot(page, `create-sent-${view.name}.png`);
      assert.deepEqual(stageErrors(page), [], `${view.name}: no errors on the page`);
      await page.close();

      // ── Change, from the section being read ───────────────────────────────
      const change = await stage.page(view);
      const changed: string[] = [];
      change.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) changed.push(r.postData() ?? "");
      });
      await stage.mount(change, "change", {
        mode: { kind: "change", slug: "corner-shop", version: "1.2", section: "12. Decisions" },
      });
      const sheet = change.getByRole("dialog");
      await sheet.waitFor();
      assert.match(
        (await sheet.innerText()).replace(/\s+/g, " "),
        /Change the PRD In or around: 12\. Decisions/,
      );
      assert.equal(
        await sheet.getByLabel("What the PRD is for").count(),
        0,
        "a change needs no title",
      );
      await sheet
        .getByLabel("What should change, in your own words")
        .fill("Cash only until spring.");
      await shot(change, `change-${view.name}.png`);
      // Auto, or a tool that can start now with the models it reported (R47); one
      // that is out of its limit is not offered, and that is said.
      const tool = sheet.getByRole("combobox", { name: "AI tool", exact: true });
      assert.deepEqual(await tool.locator("option").allInnerTexts(), [
        "Auto",
        "Codex · Loki Cloud",
        "Claude Code · Loki Cloud: Out of weekly limit",
      ]);
      await sheet.getByRole("button", { name: "Start the change" }).click();
      await sheet.getByText("A session is making the change.").waitFor();
      const sentChange = JSON.parse(changed[0]!) as { prompt: string; title: string };
      assert.equal(sentChange.title, "PRD change: corner-shop");
      assert.match(
        sentChange.prompt,
        /^Change the PRD "corner-shop" \(now version 1\.2\), in or around its section "12\. Decisions"\./,
      );
      assert.ok(sentChange.prompt.includes("> Cash only until spring."));
      assert.deepEqual(stageErrors(change), [], `${view.name}: no errors on the page`);
      await change.close();

      // An item's own proof (R135): its pictures and notes, nobody else's.
      const proof = await stage.page(view);
      await stage.mount(proof, "proof", { item: PRD.phases[0]!.items[0] });
      await proof.getByText("The till opened.").waitFor();
      assert.equal(await proof.getByRole("img", { name: "Open the till on a phone" }).count(), 1);
      assert.equal(await proof.getByText("Of another item.").count(), 0);
      assert.deepEqual(stageErrors(proof), []);
      await proof.close();

      // A review needs no words: the passes are in the prompt.
      const reviewed = await stage.page(view);
      const reviews: string[] = [];
      reviewed.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) reviews.push(r.postData() ?? "");
      });
      await stage.mount(reviewed, "change", {
        mode: { kind: "review", slug: "corner-shop", version: "1.2" },
      });
      await reviewed.getByText("It is read four times").waitFor();
      await reviewed.getByRole("button", { name: "Start the review" }).click();
      await reviewed.getByText("A session is making the change.").waitFor();
      assert.match(
        (JSON.parse(reviews[0]!) as { prompt: string }).prompt,
        /^Review the PRD "corner-shop" \(now version 1\.2\)/,
      );
      assert.deepEqual(stageErrors(reviewed), []);
      await reviewed.close();

      // The same with a chosen tool and model: a session of its own.
      const chosen = await stage.page(view);
      const injected: string[] = [];
      chosen.on("request", (r) => {
        if (r.url().endsWith("/api/inject")) injected.push(r.postData() ?? "");
      });
      await stage.mount(chosen, "change", {
        mode: { kind: "change", slug: "corner-shop", version: "1.2", section: null },
      });
      await chosen.getByLabel("What should change, in your own words").fill("Cards from spring.");
      await chosen
        .getByRole("combobox", { name: "AI tool", exact: true })
        .selectOption("cloud:codex");
      await chosen
        .getByRole("combobox", { name: "Model", exact: true })
        .selectOption("example-model");
      await chosen.getByRole("button", { name: "Start the change" }).click();
      await chosen.getByText("A session is making the change.").waitFor();
      const picked = JSON.parse(injected[0]!) as Record<string, string>;
      assert.deepEqual(
        [picked.adapter, picked.model, picked.builderChannel, picked.session],
        ["codex", "example-model", "cloud", "fresh"],
      );
      await chosen.close();

      // ── Items: add, move, remove, undo (R47) ─────────────────────────────
      const items = await stage.page(view);
      const edits: Array<{ method: string; body: Record<string, string> }> = [];
      items.on("request", (r) => {
        if (r.url().endsWith("/prd/item"))
          edits.push({ method: r.method(), body: JSON.parse(r.postData() ?? "{}") });
      });
      await stage.mount(items, "items", { data: PRD });
      const own = items.locator("[data-own-changes]");
      await own.getByText(/R2 added: One tap/).waitFor();
      assert.match(await own.innerText(), /23 Dec, \d\d:\d\d/, "each change has its time");
      await own.getByRole("button", { name: /^Undo: R2 added/ }).click();
      await items.getByRole("button", { name: "Add an item" }).click();
      await items.getByLabel("What it is, in a few words").fill("Pay with cash");
      await items.getByLabel("What must be true when it is done").fill("Cash works at the till.");
      await items.getByLabel("How to check it (optional)").fill("Pay once with cash.");
      await shot(items, `add-item-${view.name}.png`);
      await items.getByRole("button", { name: "Add it" }).click();
      await items.getByRole("dialog").waitFor({ state: "detached" });
      await items.locator(".ui-prd-row", { hasText: "R1" }).first().click();
      const itemSheet = items.getByRole("dialog");
      assert.equal(await itemSheet.getByRole("button", { name: "Move up" }).isDisabled(), true);
      await itemSheet.getByRole("button", { name: "Move down" }).click();
      await itemSheet.getByRole("button", { name: "Remove from the PRD" }).click();
      await itemSheet.waitFor({ state: "detached" });
      assert.deepEqual(
        edits.map((e) => [e.method, e.body.op ?? "undo", e.body.item ?? e.body.title]),
        [
          ["DELETE", "undo", "R2"],
          ["POST", "add", "Pay with cash"],
          ["POST", "move", "R1"],
          ["POST", "remove", "R1"],
        ],
      );
      assert.match(edits[1]!.body.body!, /\*\*Acceptance:\*\* Pay once with cash\./);
      assert.equal(
        await items.evaluate(() => document.body.dataset.reads),
        "4",
        "the list is read again after each",
      );
      // The PRD has it already (R54): said before anything is added, and the
      // person chooses.
      const twice = await stage.page(view);
      const asked: Array<Record<string, unknown>> = [];
      twice.on("request", (r) => {
        if (r.url().endsWith("/prd/item")) asked.push(JSON.parse(r.postData() ?? "{}"));
      });
      await stage.mount(twice, "items", { data: PRD, project: "known" });
      await twice.getByRole("button", { name: "Add an item" }).click();
      await twice.getByLabel("What it is, in a few words").fill("Open up the till");
      await twice.getByLabel("What must be true when it is done").fill("The till opens.");
      await twice.getByRole("button", { name: "Add it" }).click();
      await twice.getByText("R1 already asks for this: Open the till").waitFor();
      await shot(twice, `item-known-${view.name}.png`);
      await twice.getByRole("button", { name: "Add it to R1" }).click();
      await twice.waitForTimeout(200);
      assert.deepEqual(
        asked.map((b) => b.match ?? null),
        [null, { use: "report", id: "R1" }],
      );
      assert.deepEqual(stageErrors(twice), []);
      await twice.close();

      // And into the file: the form opens with the changes in words.
      await items.getByRole("button", { name: "Write them into the PRD file" }).click();
      assert.match(
        await items.getByLabel("What should change, in your own words").inputValue(),
        /^- Add R2 to phase 0: "One tap"/,
      );
      assert.equal(
        await items.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        0,
        `${view.name}: no sideways scroll`,
      );
      assert.deepEqual(stageErrors(items), []);
      await items.close();
    }
  } finally {
    await stage.close();
  }
  console.log("prd-compose-browser: ok");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
