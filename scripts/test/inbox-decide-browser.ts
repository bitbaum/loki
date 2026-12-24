/**
 * Each kind of line is decided in the Inbox's own panel, with what is needed to
 * decide in view (R8), and every reader of the Inbox shares one request (R45).
 *
 *   npx tsx scripts/test/inbox-decide-browser.ts
 */
import assert from "node:assert/strict";
import type { Request } from "playwright";
import { composeInboxList, type InboxItem } from "../../src/lib/inbox/list";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const now = Date.now();
const at = new Date(now - 3_600_000).toISOString();
const RUN = "11111111-1111-4111-8111-111111111111";
const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const items: InboxItem[] = [
  {
    id: "report:r1",
    group: "visitor-reports",
    who: "Corner shop",
    text: "The opening hours are wrong.",
    at,
    action: "Decide",
    href: "/inbox/reports?project=shop&focus=r1",
    feedback: { id: "r1", hasPictures: true, page: "/contact", projectId: "p1" },
  },
  {
    id: "runs:shop",
    group: "failed-runs",
    who: "Corner shop",
    text: "2 runs ran out of time. Run it again or put it away.",
    at,
    action: "Decide",
    href: "/terminal?tab=shop",
    failed: { runIds: [RUN], projectKey: "shop", intent: "custom" },
  },
  {
    id: "request:q1",
    group: "studio-requests",
    who: "bakery.example",
    text: "A build request waits for your decision.",
    at,
    action: "Decide",
    href: "/inbox/approvals#build-requests",
    requestId: "q1",
  },
  {
    id: "alert:a1",
    group: "alerts",
    who: "Loki",
    text: "A fix could not go live.",
    at,
    action: "Open",
    href: "/projects?project=shop",
    dismiss: { kind: "alert", id: "a1" },
  },
  {
    id: "machine:local",
    group: "machines",
    who: "studio-pc",
    text: "The disk is nearly full: 2.5 GB free of 233 GB. When it is full, the work on it stops.",
    at,
    action: "Free up space",
    href: "/compute",
    cleanup: { machine: "local", computer: "c0ffee00-1111" },
  },
];

async function main() {
  const stage = await openStage({
    label: "inbox-decide",
    entry: `import{InboxList}from'./src/components/inbox/InboxList';
            import{InboxNavCount}from'./src/components/inbox/InboxNavCount';
            window.stage={list:()=><><InboxNavCount/><InboxList/></>};`,
    routes: {
      "/api/v1/inbox": {
        ok: true,
        inbox: { ...composeInboxList({ items, now }), unread: [], tests: [] },
      },
      "/api/feedback/r1/screenshot": { screenshots: [PIXEL] },
      "/api/feedback/r1/dispatch": { ok: true },
      "/api/v1/projects/p1/prd": {
        ok: true,
        prd: {
          state: "ready",
          data: {
            slug: "shop",
            nextItemId: null,
            phases: [{ key: "0", label: "Phase 0", items: [] }],
          },
        },
      },
      // Added, but the comparison could not be made: the person is told.
      "/api/v1/projects/p1/prd/item": { ok: true, item: "R7", kept: true, compared: false },
      [`/api/v1/inbox/runs?run=${RUN}&intent=custom`]: { ok: true, task: "Fix the opening hours" },
      "/api/v1/inbox/runs": { ok: true, dismissed: 1 },
      "/api/inject": { ok: true, runId: "x" },
      "/api/build-requests/q1": {
        ok: true,
        website: "bakery.example",
        words: "Warmer",
        look: null,
      },
      "/api/alerts/a1/dismiss": { ok: true },
      "/api/machines/cleanup": {
        ok: true,
        commandId: "look",
        resultUrl: "/api/machines/cleanup/look",
      },
      "/api/machines/cleanup/look": {
        status: "plan",
        plan: {
          id: "0badcafe",
          madeAt: at,
          bytes: 6 * 1024 ** 3,
          remove: [
            {
              id: "w1",
              kind: "worktree",
              path: "/home/me/.loki/worktrees/shop/a",
              bytes: 4 * 1024 ** 3,
            },
            { id: "c1", kind: "cache", path: "/home/me/.cache/pnpm", bytes: 2 * 1024 ** 3 },
          ],
          kept: [
            {
              path: "/home/me/.loki/worktrees/shop/b",
              bytes: null,
              why: "it has uncommitted work, or that is not known",
            },
          ],
        },
      },
    },
    modules: {
      "@/components/today/ActionButtons":
        "export function ActionButtons(){return <button type='button'>Approve</button>}",
    },
  });
  if (!stage) return;
  try {
    const page = await stage.page({ width: 390, height: 844, theme: "dark" });
    const asked: string[] = [];
    const sent: Array<{ url: string; body: unknown }> = [];
    page.on("request", (r: Request) => {
      const url = new URL(r.url());
      if (!url.pathname.startsWith("/api/")) return;
      if (r.method() === "GET") asked.push(url.pathname + url.search);
      else sent.push({ url: url.pathname, body: r.postDataJSON() as unknown });
    });
    await stage.mount(page, "list");
    await page.locator(".ui-dlist-row").first().waitFor();
    assert.equal(asked.filter((u) => u === "/api/v1/inbox").length, 1, "one request for the list");
    assert.equal(asked.filter((u) => u.includes("count=1")).length <= 1, true);
    await page.getByLabel("5 decisions wait for you").waitFor();

    const panel = page.getByTestId("decision-panel");
    const open = async (text: string) => {
      const back = page.getByRole("button", { name: "Inbox" });
      if (await back.count()) await back.click();
      await page.locator(".ui-dlist-row", { hasText: text }).click();
      await panel.waitFor();
    };
    const until = async (url: string) => {
      for (let i = 0; i < 50 && !sent.some((s) => s.url === url); i++)
        await page.waitForTimeout(50);
      const hit = sent.find((s) => s.url === url);
      assert.ok(hit, `${url} was sent (sent: ${sent.map((s) => s.url).join(", ")})`);
      return hit.body;
    };

    await open("The opening hours");
    await panel.getByRole("button", { name: "Open picture 1 of 1" }).waitFor();
    await panel.getByText("/contact").waitFor();
    assert.deepEqual(await smallTapTargets(page, ".ui-dpanel-actions > *"), []);
    await panel.getByRole("button", { name: "Approve fix" }).click();
    await until("/api/feedback/r1/dispatch");

    await open("2 runs ran out");
    await panel.getByText("Fix the opening hours").waitFor();
    await panel.getByRole("button", { name: "Run it again" }).click();
    assert.deepEqual(await until("/api/inject"), {
      tab: "shop",
      customPrompt: "Fix the opening hours",
    });
    assert.deepEqual(await until("/api/v1/inbox/runs"), { runIds: [RUN] });

    await open("A build request");
    await panel.getByText("Warmer").waitFor();
    await panel.getByRole("button", { name: "Approve and build" }).click();
    assert.deepEqual(await until("/api/build-requests/q1"), { decision: "approve" });

    await open("A fix could not go live");
    await panel.getByRole("button", { name: "Put it away" }).click();
    await until("/api/alerts/a1/dismiss");

    // A full disk: looking lists what goes and its size, and removes nothing.
    await open("The disk is nearly full");
    await panel.getByRole("button", { name: "See what can go" }).click();
    await panel.getByText("2 things can go, about 6.0 GB.").waitFor();
    await panel.getByText("What stays, and why").waitFor();
    assert.deepEqual(
      sent.filter((s) => s.url === "/api/machines/cleanup").map((s) => s.body),
      [{ machine: "local", computer: "c0ffee00-1111" }],
    );
    assert.deepEqual(
      await smallTapTargets(
        page,
        ".ui-dpanel .ui-btn-primary, .ui-dpanel .ui-btn-secondary, .ui-dpanel-more",
      ),
      [],
    );
    await panel.getByRole("button", { name: "Remove these 2" }).click();
    await page.waitForTimeout(300);
    assert.deepEqual(sent.filter((s) => s.url === "/api/machines/cleanup").at(-1)!.body, {
      machine: "local",
      computer: "c0ffee00-1111",
      planId: "0badcafe",
    });

    // A decision asks for the list again at once.
    await page.waitForTimeout(300);
    assert.ok(asked.filter((u) => u === "/api/v1/inbox").length > 1);
    assert.deepEqual(stageErrors(page), []);
    console.log("inbox-decide-browser: ok");
  } finally {
    await stage.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
