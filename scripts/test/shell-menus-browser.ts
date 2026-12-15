/**
 * The phone's More sheet in a real browser with the app's stylesheet
 * (redesign PRD 4.1, 4.2; item R7): the account first, then Compute with
 * each machine's line, Robots, Activity, the Private area as one row, Settings, Look,
 * Help, and Sign out last and apart. Fixture data.
 *
 *   WALK_DIR=docs/walks/2026-12-redesign/R7 npx tsx scripts/test/shell-menus-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openStage, smallTapTargets, stageErrors, type StageView } from "./lib/render-fixture";
import { machineStatusOf } from "../../src/lib/status/model";

const now = new Date();
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const laptop = machineStatusOf(
  {
    channel: "local",
    observedAt: ago(20_000),
    runnerVersion: "0.8.77",
    machine: {
      hostname: "g-latitudee7470",
      cpus: 4,
      memTotalMb: 31900,
      memAvailableMb: 13300,
      diskTotalMb: 233 * 1024,
      diskFreeMb: 9.3 * 1024,
      swapTotalMb: 19000,
      swapFreeMb: 9000,
    },
    powerSource: "ac",
    panes: [],
    aiTools: null,
  },
  { connected: true, now },
);
const cloud = machineStatusOf(
  {
    channel: "cloud",
    observedAt: ago(40_000),
    runnerVersion: "box-0.8.77",
    machine: { hostname: "bitbaum", memTotalMb: 15900, memAvailableMb: 6800 },
    powerSource: null,
    panes: [],
    aiTools: null,
  },
  { connected: true, now },
);

const SESSION = `
  export const useSession = () => ({ data: { user: { name: "Fixture Owner", email: "owner@fixture.invalid" } }, status: "authenticated" });
  export const signOut = () => Promise.resolve();
  export const SessionProvider = ({ children }) => children;`;
const zone = (configured: boolean, unlocked: boolean) =>
  `export const usePrivateZone = () => ({ configured: ${configured}, unlocked: ${unlocked}, lock() {}, refresh() {} });`;

const WALK_DIR = process.env.WALK_DIR;

async function sheet(viewer: "owner" | "member", configured: boolean) {
  return openStage({
    label: "shell-menus",
    entry: `import{MobileNavSheet}from'./src/components/shell/MobileNavSheet';
            window.stage={more:()=><MobileNavSheet pathname="/inbox" onClose={()=>{}}/>};`,
    routes: {
      "/api/v1/status": {
        status: { machines: [cloud, laptop], readAt: now.toISOString(), viewer },
      },
    },
    modules: {
      "next-auth/react": SESSION,
      "@/hooks/use-private-zone": zone(configured, false),
      "@/components/feedback/FeedbackNavCount": "export const FeedbackNavCount = () => null;",
    },
  });
}

async function main() {
  const stage = await sheet("owner", true);
  if (!stage) return;
  try {
    const views: Array<StageView & { name: string }> = [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "360-dark", width: 360, height: 800, theme: "dark" },
    ];
    for (const view of views) {
      const page = await stage.page(view);
      await stage.mount(page, "more");
      await page.getByText("g-latitudee7470").waitFor();
      const dialog = page.getByRole("dialog", { name: "More" });
      const text = (await dialog.innerText()).replace(/\s+/g, " ");
      // Who is signed in, first.
      assert.match(text, /^Fixture Owner Owner · signed in on this phone/);
      // The decided order (PRD 4.2), with the old pages between the menu and Sign out.
      const order = [
        "Compute",
        "Robots",
        "Activity",
        "Private area",
        "Settings",
        "Look",
        "Help and report a problem",
        "Sign out",
      ];
      const at = order.map((label) => text.indexOf(label));
      assert.ok(
        at.every((i) => i >= 0),
        `${view.name}: every row is there (${at})`,
      );
      assert.deepEqual(
        [...at].sort((a, b) => a - b),
        at,
        `${view.name}: in the decided order`,
      );
      assert.equal(text.trim().endsWith("Sign out"), true, "Sign out is last");
      // Compute says how many need care, and each machine by its own name.
      assert.match(text, /Compute 1 needs care/);
      assert.match(text, /Loki Cloud · online/);
      assert.match(text, /g-latitudee7470 · online · disk 96%/);
      assert.match(text, /Private area locked · PIN/);
      // Business exists since R16's first page: the owner's row, marked as theirs.
      assert.match(text, /Business owner only/);
      assert.ok(
        text.indexOf("Business") < text.indexOf("Private area"),
        "Business comes before the Private area",
      );
      assert.equal(
        await dialog.getByRole("link", { name: /Business/ }).getAttribute("href"),
        "/admin",
      );
      assert.doesNotMatch(text, /Your computer|This computer/);
      assert.deepEqual(await smallTapTargets(page, "[role=dialog] a, [role=dialog] button"), []);
      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      assert.ok(sideways <= 0, `${view.name}: no sideways scroll`);
      assert.deepEqual(stageErrors(page), []);
      if (WALK_DIR) {
        fs.mkdirSync(WALK_DIR, { recursive: true });
        await page.screenshot({ path: path.join(WALK_DIR, `more-owner-${view.name}.png`) });
      }
      await page.close();
    }
  } finally {
    await stage.close();
  }

  // A member who never set a PIN: no Private area, no Business, same order.
  const member = await sheet("member", false);
  if (!member) return;
  try {
    const page = await member.page({ width: 390, height: 844, theme: "dark" });
    await member.mount(page, "more");
    await page.getByText("g-latitudee7470").waitFor();
    const text = (await page.getByRole("dialog", { name: "More" }).innerText()).replace(
      /\s+/g,
      " ",
    );
    assert.match(text, /Member · signed in on this phone/);
    assert.doesNotMatch(text, /Private area|Business/);
    if (WALK_DIR) await page.screenshot({ path: path.join(WALK_DIR, "more-member-390-dark.png") });
  } finally {
    await member.close();
  }
  // The phone bar: the Inbox tab carries the Inbox's own count (PRD 6.2, one
  // count everywhere), and nothing when the count could not be read.
  for (const [name, route, expected] of [
    ["count", { total: 12, unread: 3 }, "12 decisions wait for you"],
    ["one", { total: 1, unread: 0 }, "1 decision waits for you"],
    ["unread", { status: 500, body: { ok: false } }, null],
    ["zero", { total: 0, unread: 0 }, null],
  ] as const) {
    const bar = await openStage({
      label: `shell-bar-${name}`,
      entry: `import{MobileNav}from'./src/components/shell/MobileNav';
              window.stage={bar:()=><MobileNav/>};`,
      routes: { "/api/v1/inbox?count=1": route },
      modules: {
        "next-auth/react": SESSION,
        "@/hooks/use-private-zone": zone(true, false),
        "@/components/feedback/FeedbackNavCount": "export const FeedbackNavCount = () => null;",
      },
    });
    if (!bar) return;
    try {
      const page = await bar.page({ width: 390, height: 844, theme: "dark" });
      await bar.mount(page, "bar");
      const inbox = page.getByRole("link", { name: "Inbox" });
      await inbox.waitFor();
      if (expected) {
        await page.getByLabel(expected).waitFor();
        assert.equal(await page.getByLabel(expected).innerText(), String(route.total));
        if (WALK_DIR && name === "count")
          await page.screenshot({ path: path.join(WALK_DIR, "bar-inbox-count-390-dark.png") });
      } else {
        await page.waitForTimeout(400);
        assert.equal(await page.locator(".ui-tab-count").count(), 0, `${name}: no count shown`);
      }
    } finally {
      await bar.close();
    }
  }
  // The top bar, from a tablet's width up: the same count as a link to the
  // Inbox, as the sheets draw it ("12 need you"). Not on a phone, where the
  // bottom bar's Inbox tab carries it.
  const top = await openStage({
    label: "shell-top-count",
    entry: `import{InboxTopCount}from'./src/components/inbox/InboxNavCount';
            window.stage={top:()=><header className="ui-app-topbar"><div className="ui-app-topbar-right"><InboxTopCount/></div></header>};`,
    routes: { "/api/v1/inbox?count=1": { total: 12, unread: 3 } },
  });
  if (!top) return;
  try {
    const wide = await top.page({ width: 1280, height: 800, theme: "dark" });
    await top.mount(wide, "top");
    const link = wide.getByRole("link", { name: "12 decisions wait for you" });
    await link.waitFor();
    assert.equal((await link.innerText()).replace(/\s+/g, " "), "12 need you");
    assert.equal(await link.getAttribute("href"), "/inbox");
    if (WALK_DIR)
      await wide.screenshot({
        path: path.join(WALK_DIR, "top-count-1280-dark.png"),
        clip: { x: 0, y: 0, width: 1280, height: 80 },
      });
    const phone = await top.page({ width: 390, height: 844, theme: "dark" });
    await top.mount(phone, "top");
    await phone.waitForTimeout(400);
    assert.equal(
      await phone
        .locator(".ui-topbar-need")
        .isVisible()
        .catch(() => false),
      false,
    );
  } finally {
    await top.close();
  }
  console.log("shell-menus-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
