/**
 * What R5.6 added to the PRD page, in a real browser with the app's
 * stylesheet: the time on the version line, the build's own status list, the
 * full PRD to read one section at a time, and the "could not be read" state.
 * Fixture data ("Corner shop").
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R5.6 npx tsx scripts/test/prd-truth-browser.ts
 */
import { parsePrdSuggestions } from "../../src/lib/prd/suggestions";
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
      // What the build suggests the PRD should say, read by the real parser.
      suggestions: parsePrdSuggestions(
        "# Suggestions\n\n1. **Say what a walk is for an item with no screen.** R3 has none, so no picture can be saved for it.\n2. **Name the opening hours' source.** The hours page reads a file nobody owns.\n",
      ),
    },
  ],
  changes: [
    { version: "2.3", when: "4 Jan 2027, 11:42", text: "the hours page was added." },
    { version: "2.2", when: "3 Jan 2027, 18:05", text: "the shelves item was split." },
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
            window.stage={view:(p)=><PrdView data={p.data} projectId="ready"/>,
              start:(p)=><PrdView data={p.data} projectId="ready" startIn="corner-shop"/>,
              tab:(p)=><PrdTab projectId={p.id}/>};`,
    routes: {
      "/api/v1/projects/ready/prd?section=0&slug=corner-shop": { ok: true, section: sections[0] },
      "/api/v1/projects/ready/prd?section=1&slug=corner-shop": { ok: true, section: sections[1] },
      "/api/agents/handoffs?project=corner-shop": {
        entries: [
          {
            id: "1",
            at: "2026-12-15T10:00:00Z",
            project: "corner-shop",
            item: "R1",
            kind: "review",
            speaker: "Reviewer",
            target: "Builder",
            text: "Check historical evidence.",
          },
        ],
        next: null,
      },
      "/api/control/tab-inject": {
        ok: true,
        mode: "queued",
        openUrl: "/terminal?source=cloud&tab=corner-shop",
      },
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
      "/api/control/prd-build": { ok: true, paused: true, item: "R2" },
      "/api/v1/projects/ready/prd?catalog=1": { ok: true, slugs: ["corner-shop", "shipping"] },
      "/api/v1/projects/ready/prd?catalog=progress": {
        ok: true,
        plans: [
          {
            slug: "shipping",
            title: "Shipping plan",
            version: "2",
            built: 2,
            verified: 1,
            total: 4,
            inProgress: 1,
            held: 0,
          },
        ],
      },
      "/api/v1/projects/ready/prd": { ok: true, prd: { state: "ready", data } },
      "/api/v1/projects/ready/prd?slug=shipping": {
        ok: true,
        prd: { state: "ready", data: { ...data, slug: "shipping", title: "Shipping plan" } },
      },
      "/api/v1/projects/gone/prd": {
        ok: true,
        prd: {
          state: "file-unreadable",
          looked: "the private folder for PRDs is gone or cannot be opened",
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
      // R5.8: the versions, and that this build has not read the newest one
      // (its list names no version at all).
      assert.match(body, /2\.3 · 4 Jan 2027, 11:42 the hours page was added\./);
      assert.match(body, /does not say which PRD version it has read\. The PRD is at 2\.3\./);
      // R5.5: what the build suggests the PRD should say, each opening to
      // its reason; and that none of it changes the PRD.
      const suggested = page.getByRole("region", { name: "Suggestions from the build · 2" });
      await suggested.waitFor();
      assert.match(
        (await suggested.innerText()).replace(/\s+/g, " "),
        /None of these changes the PRD\. To accept one, change the PRD in a new version\./,
      );
      await suggested.getByText("Say what a walk is for an item with no screen").click();
      await suggested.getByText("R3 has none, so no picture can be saved for it.").waitFor();
      // 9A.1: the list filters by phase.
      const phasePick = page.getByRole("combobox", { name: "Phase" });
      assert.equal(await phasePick.count(), 1, "the fixture has more than one phase");
      {
        const options = await phasePick.locator("option").allInnerTexts();
        assert.equal(options[0], "All phases");
        const rowsBefore = await page.locator(".ui-prd-row").count();
        await phasePick.selectOption({ index: 1 });
        const rowsOne = await page.locator(".ui-prd-row").count();
        assert.ok(rowsOne > 0 && rowsOne < rowsBefore, "one phase shows fewer rows");
        assert.equal(await page.locator(".ui-prd-phase").count(), 1, "and only its heading");
        await phasePick.selectOption("all");
        assert.equal(await page.locator(".ui-prd-row").count(), rowsBefore);
      }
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

      // R5.2: an item nothing links to can be started from its sheet, and the
      // session is marked as building that item.
      await stage.mount(page, "start", { data });
      await page.locator(".ui-prd-row").first().waitFor();
      const requests: string[] = [];
      // Pause and Go on: what was recorded and what was told, in order.
      const order: string[] = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/api/control/tab-inject")) requests.push(r.postData() ?? "");
        if (r.url().endsWith("/api/control/prd-build"))
          order.push(`record:${(JSON.parse(r.postData() ?? "{}") as { action?: string }).action}`);
        else if (r.url().endsWith("/api/control/tab-inject")) order.push("tell");
      });
      const notStarted = page.locator(".ui-prd-row", { hasText: "No linked evidence" }).first();
      await notStarted.click();
      await page.getByRole("button", { name: "Use in build" }).click();
      await page
        .getByRole("combobox", { name: "AI tool", exact: true })
        .selectOption("cloud:codex");
      await page
        .getByRole("combobox", { name: "Model", exact: true })
        .selectOption("example-model");
      await page.getByRole("button", { name: "Start a session for this item" }).click();
      await page.getByText("A session was started for this item.").waitFor();
      const sentBody = JSON.parse(requests[0]!) as {
        tab: string;
        prompt: string;
        title: string;
        prd: { slug: string; item: string };
      };
      assert.equal(sentBody.tab, "corner-shop");
      assert.match(sentBody.prompt, /Check historical evidence/);
      assert.equal(JSON.parse(requests[0]!).prdAgent, "codex");
      assert.equal(JSON.parse(requests[0]!).model, "example-model");
      assert.equal(JSON.parse(requests[0]!).prdMachine, "cloud");
      assert.equal(sentBody.prd.slug, "corner-shop");
      assert.match(
        sentBody.prompt,
        new RegExp(
          `^Build item ${sentBody.prd.item} of the PRD "corner-shop" \\(version 2\\.3, 4 Jan 2027, 11:42\\)`,
        ),
      );
      assert.match(sentBody.prompt, /docs\/walks\/2027-01\//);
      assert.ok(sentBody.title.startsWith(`${sentBody.prd.item} · `));
      assert.equal(
        await page.getByRole("link", { name: "Open it in the Terminal" }).getAttribute("href"),
        "/terminal?source=cloud&tab=corner-shop",
      );
      await page.keyboard.press("Escape");

      // R5.3: the controls of a build session, the same on a phone and a
      // computer: watch it, send it a note, ask it to stop.
      const report = {
        tab: "corner-shop~a1",
        state: "working" as const,
        heldReason: null,
        done: "The hours page.",
        next: "The shelves.",
        commit: null,
        tests: null,
        aiTool: "Claude Code",
        updatedAt: new Date("2027-01-04T11:50:00Z").toISOString(),
        claims: [],
        workingOn: ["R2"],
        builds: "R2",
      };
      await stage.mount(page, "start", { data: { ...data, reports: [report] } });
      const controls = page.locator(".ui-prd-controls");
      await controls.waitFor();
      assert.equal(
        await controls.getByRole("link", { name: "Watch" }).getAttribute("href"),
        "/terminal?project=corner-shop~a1",
      );
      const sentBefore = requests.length;
      const send = controls.getByRole("button", { name: "Send the note" });
      assert.equal(await send.isDisabled(), true, "an empty note is not sent");
      await controls
        .getByRole("textbox", { name: "Note to the session" })
        .fill("Do the shelves next.");
      await send.click();
      await controls.getByText("The session reads it before its next step.").waitFor();
      const note = JSON.parse(requests[sentBefore]!) as {
        tab: string;
        prompt: string;
        prd?: unknown;
      };
      assert.equal(note.tab, "corner-shop~a1");
      assert.match(note.prompt, /^A note from the owner about this build\./);
      assert.match(note.prompt, /Do the shelves next\.$/);
      assert.equal(note.prd, undefined, "a note steers the session; it does not start a build");
      await controls.getByRole("button", { name: "Ask it to stop" }).click();
      await controls.getByText(/^It finishes the step it is on/).waitFor();
      assert.match(
        (JSON.parse(requests[sentBefore + 1]!) as { prompt: string }).prompt,
        /^The owner asks you to stop this build\. Finish the step you are on, commit it, write your handoff/,
      );
      // Pause: recorded on the build first, then the session is told; the
      // button becomes "Go on", which clears the record and tells it again.
      order.length = 0;
      const told = requests.length;
      await controls.getByRole("button", { name: "Pause", exact: true }).click();
      await controls
        .getByText(/^Paused\. It finishes the step it is on, commits, and waits\./)
        .waitFor();
      assert.deepEqual(order, ["record:pause", "tell"], "recorded before the session is told");
      assert.match(
        (JSON.parse(requests[told]!) as { prompt: string }).prompt,
        /^The owner pauses this build\./,
      );
      await controls.getByRole("button", { name: "Go on", exact: true }).click();
      await controls.getByText("It has been told to go on.").waitFor();
      assert.deepEqual(order, ["record:pause", "tell", "record:go-on", "tell"]);
      assert.equal(await controls.getByRole("button", { name: "Pause", exact: true }).count(), 1);
      for (const control of await controls.locator("a, button").all()) {
        const box = await control.boundingBox();
        assert.ok(box && box.height >= 44, "each control is a finger's size");
      }
      if (WALK_DIR)
        await controls.screenshot({ path: path.join(WALK_DIR, `prd-controls-${view.name}.png`) });
      // A session that has ended has nothing to steer; a viewer who may not
      // start work is shown no controls.
      await stage.mount(page, "start", {
        data: { ...data, reports: [{ ...report, state: "ended" }] },
      });
      await page.locator(".ui-prd-report").first().waitFor();
      assert.equal(await page.locator(".ui-prd-controls").count(), 0);
      await stage.mount(page, "start", { data });
      await page.locator(".ui-prd-row").first().waitFor();
      // An item with work already linked is not offered a second session.
      await page.locator(".ui-prd-row", { hasText: "In progress" }).first().click();
      await page.getByRole("dialog").waitFor();
      assert.equal(
        await page.getByRole("button", { name: "Start a session for this item" }).count(),
        0,
      );
      await page.keyboard.press("Escape");

      await stage.mount(page, "tab", { id: "ready" });
      // A list of plans, each with how far it is, and the choice in the address
      // so a link opens the same one (R48).
      await page.getByRole("button", { name: /^Plan:/ }).click();
      await page
        .getByRole("option", {
          name: /Shipping plan.*v2 · 2 built, 1 verified of 4 · 1 in progress/,
        })
        .click();
      await page.getByRole("heading", { name: "Shipping plan" }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("prd"), "shipping");
      assert.equal(
        new URL(
          (await page.getByText("See it as screens").getAttribute("href")) ?? "",
          "https://fixture.test",
        ).searchParams.get("slug"),
        "shipping",
      );

      // 4. A file that could not be read is said as that.
      await stage.mount(page, "tab", { id: "gone" });
      await page.getByText("The PRD file could not be read").waitFor();
      const gone = (await page.locator("#app").innerText()).replace(/\s+/g, " ");
      assert.match(gone, /the private folder for PRDs is gone or cannot be opened/);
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
