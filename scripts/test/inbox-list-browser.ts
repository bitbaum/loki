/**
 * The Inbox's list in a real browser with the app's stylesheet (redesign PRD
 * 6.3, item R8): the list, nothing waiting, loading, and "could not be read".
 * Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R8 npx tsx scripts/test/inbox-list-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";
import { composeInboxList, type InboxItem } from "../../src/lib/inbox/list";

const now = Date.now();
const ago = (ms: number) => new Date(now - ms).toISOString();
const H = 3_600_000;
const D = 24 * H;
const items: InboxItem[] = [
  {
    id: "report:1",
    group: "visitor-reports",
    who: "Corner shop",
    text: "Replace the external link on the “Listen” button.",
    at: ago(5 * D),
    action: "Open",
    href: "/feedback?project=loki&focus=1",
  },
  {
    id: "report:2",
    group: "visitor-reports",
    who: "Loki",
    text: "A call from the widget to Loki failed on the pricing page.",
    at: ago(3 * D),
    action: "Open",
    href: "/feedback/2",
  },
  {
    id: "runs:a",
    group: "failed-runs",
    who: "Corner shop",
    text: "6 runs ran out of time.",
    at: ago(2 * H),
    action: "Retry",
    href: "/terminal?tab=corner-shop",
  },
  {
    id: "runs:b",
    group: "failed-runs",
    who: "Loki",
    text: "2 runs stopped partway.",
    at: ago(3 * H),
    action: "Continue",
    href: "/terminal?tab=loki",
  },
  {
    id: "fix:1",
    group: "suggested-fixes",
    who: "Loki",
    text: "Name sessions after their task, not the first words of the prompt.",
    at: ago(H),
    action: "Approve fix",
    href: "/feedback/3",
  },
  {
    id: "approval:1",
    group: "approvals",
    who: "Loki",
    text: "Send the weekly summary to the team.",
    at: ago(40 * 60_000),
    action: "Review",
    href: "/approvals",
    detail: "Hi team, here is the weekly summary: three sites shipped, one waits on a client.",
    reason: "It is Monday and the summary is not sent yet.",
    actionId: "a-1",
  },
  {
    id: "report:9",
    group: "visitor-reports",
    who: "Corner shop",
    text: "The opening hours are wrong on the contact page.",
    at: ago(19 * D),
    action: "Open",
    href: "/feedback/9",
  },
];
const clock = (t: number) => new Date(t).toISOString().slice(11, 16);
const inbox = { ...composeInboxList({ items, now, clock }), unread: [], tests: [] };
const empty = { ...composeInboxList({ items: [], now, clock }), unread: [], tests: [] };
const WALK_DIR = process.env.WALK_DIR;

async function main() {
  const stageFor = (answer: unknown) =>
    openStage({
      label: "inbox-list",
      entry: `import{InboxList}from'./src/components/inbox/InboxList';
              window.stage={list:()=><InboxList/>};`,
      routes: answer ? { "/api/v1/inbox": answer } : {},
      // The yes and no buttons call a server action; the stage has no server.
      modules: {
        "@/components/today/ActionButtons":
          "export function ActionButtons(){return <button type='button'>Approve</button>}",
      },
    });
  const stage = await stageFor({ ok: true, inbox });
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
      await stage.mount(page, "list");
      await page.locator(".ui-dlist-row").first().waitFor();
      if (view.width >= 1280) {
        const listWidth = await page
          .locator(".ui-list-detail-list")
          .evaluate((el) => el.clientWidth);
        assert.ok(listWidth >= 480, `${view.name}: the list is ${listWidth}px, under 480`);
        if (view.width >= 1920) {
          const pane = await page.locator(".ui-list-detail-pane").evaluate((el) => el.clientWidth);
          assert.ok(pane > 0, `${view.name}: Inbox uses the width beside the list`);
        }
        const rowBox = await page
          .locator(".ui-dlist-text")
          .first()
          .evaluate((el) => ({
            height: el.clientHeight,
            line: Number.parseFloat(getComputedStyle(el).lineHeight) || 20,
          }));
        assert.ok(
          rowBox.height <= rowBox.line * 2 + 2,
          `${view.name}: a decision wraps past two lines`,
        );
      }
      const text = (await page.locator(".ui-dlist").innerText()).replace(/\s+/g, " ");
      assert.match(
        text,
        /^7 decisions wait for you: 6 from the last 2 weeks, 1 older\. Each line is one\./,
      );
      const order = [
        "Approvals 1",
        "Visitor reports 2",
        "Failed runs 2",
        "Suggested fixes 1",
        "Older than 2 weeks · 1",
      ].map((l) => text.indexOf(l));
      // What the person sent themselves has its own list, one tap from here.
      assert.equal(
        await page.getByRole("link", { name: "Sent by you" }).getAttribute("href"),
        "/inbox/sent",
      );
      assert.ok(
        order.every((i) => i >= 0),
        `${view.name}: every group is there (${order})`,
      );
      assert.deepEqual(
        [...order].sort((a, b) => a - b),
        order,
        `${view.name}: groups in the fixed order`,
      );
      assert.match(text, /These may already be fixed\. Check them or close them\./);
      // A stretch of time can be shown on its own, and the count stays said.
      await page.getByRole("button", { name: "Older 1" }).click();
      assert.equal(await page.locator(".ui-dlist-row").count(), 1);
      await page.getByRole("button", { name: "All 7" }).click();
      assert.equal(await page.locator(".ui-dlist-row").count(), 7);
      // Each line: who, what, how long ago, the one thing to do; it opens that place.
      const first = page.locator(".ui-dlist-row").first();
      assert.equal(await first.getAttribute("href"), "/approvals");
      assert.match(
        (await first.innerText()).replace(/\s+/g, " "),
        /Loki Send the weekly summary to the team\. 40m ago Review/,
      );
      assert.deepEqual(await smallTapTargets(page, ".ui-dlist-row"), []);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll`,
      );
      // The decision panel: beside the list from 1024 px, and a full-screen
      // detail with Back on a phone.
      if (view.width < 1024) await first.click();
      const panel = page.getByTestId("decision-panel");
      await panel.waitFor();
      const panelText = (await panel.innerText()).replace(/\s+/g, " ");
      assert.match(panelText, /the weekly summary: three sites shipped/);
      assert.match(panelText, /Why Loki asks It is Monday/);
      assert.match(panelText, /Approve/);
      assert.equal(await first.getAttribute("aria-current"), "true");
      assert.deepEqual(await smallTapTargets(page, ".ui-dlist-row"), []);
      assert.ok(
        (await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        )) <= 0,
        `${view.name}: no sideways scroll with the panel open`,
      );
      if (WALK_DIR) {
        await page.screenshot({
          path: path.join(WALK_DIR, `inbox-panel-${view.name}.png`),
        });
      }
      if (view.width >= 1024) {
        await panel.getByRole("button", { name: "Close" }).click();
      } else {
        await page.getByRole("button", { name: "Inbox" }).click();
      }
      assert.equal(await page.getByTestId("decision-panel").count(), 0);
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({
          path: path.join(WALK_DIR, `inbox-list-${view.name}.png`),
          fullPage: true,
        });
      }
      await page.close();
    }
  } finally {
    await stage.close();
  }

  // Nothing waiting.
  const clear = await stageFor({ ok: true, inbox: empty });
  if (clear) {
    const page = await clear.page({ width: 390, height: 844, theme: "dark" });
    await clear.mount(page, "list");
    await page.getByText("Nothing needs you.").waitFor();
    if (WALK_DIR) await page.screenshot({ path: path.join(WALK_DIR, "inbox-empty-390-dark.png") });
    await clear.close();
  }
  // A group that could not be read is said, and nothing claims it is empty.
  const partial = await stageFor({ ok: true, inbox: { ...empty, unread: ["visitor-reports"] } });
  if (partial) {
    const page = await partial.page({ width: 390, height: 844, theme: "dark" });
    await partial.mount(page, "list");
    await page.getByText("Nothing that could be read needs you.").waitFor();
    await page.getByText(/Could not be read just now: Visitor reports/).waitFor();
    await partial.close();
  }
  console.log("inbox-list-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
