/**
 * The order of a PRD on its page (R53): the next item says why, the whole
 * order opens, and "Build it next" is sent and shown as the person's choice
 * with its time. At 390 and 1280.
 *
 * Run: npx tsx scripts/test/prd-queue-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PRD_CHANGE_COPY } from "@/config/prd-copy";
import type { KeptChange } from "@/lib/prd/item-layer";
import { buildPrdPage } from "@/lib/prd/page-data";
import { parsePrd } from "@/lib/prd/parse";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const text = fs
  .readFileSync("scripts/test/fixtures/prd/sample-prd.md", "utf8")
  .replace("**R0.1a** **Clean up**", "**R0.1a** Blocks R1 and R2. **Clean up**");
const page = (own: KeptChange[]) =>
  buildPrdPage({
    slug: "corner-shop",
    file: "docs/prd/corner-shop/SHOP-PRD.md",
    prd: parsePrd(text),
    evidence: {
      pullRequests: [],
      sessions: [],
      walks: {},
      tests: {},
      isLive: () => false,
      batchBranch: "next",
    },
    own,
    now: new Date("2027-01-04T12:00:00Z"),
  });
const pin: KeptChange = {
  itemId: "R2",
  kind: "pin",
  comment: "pin",
  title: "Shelves",
  body: "",
  place: null,
  createdAt: new Date("2027-01-04T11:30:00Z"),
};

async function main() {
  const stage = await openStage({
    label: "prd-queue",
    entry: `import{useState}from'react';import{PrdView}from'./src/components/prd/PrdView';
      function View({before,after}){const[done,setDone]=useState(false);
        return <PrdView data={done?after:before} projectId="shop" startIn="shop" onChanged={()=>setDone(true)}/>}
      window.stage={view:(p)=><View {...p}/>};`,
    routes: { "/api/v1/projects/shop/prd/item": { ok: true, item: "R2", kept: true } },
  });
  if (!stage) return console.log("prd-queue-browser: no Chromium here; skipped");
  const walk = process.env.WALK_DIR;
  try {
    for (const width of [390, 1280]) {
      const view = await stage.page({ width, height: 844, theme: "dark" });
      await stage.mount(view, "view", { before: page([]), after: page([pin]) });
      const next = view.locator(".ui-prd-now");
      assert.match((await next.innerText()).replace(/\s+/g, " "), /R0\.1a .*Blocks R1 and R2/);

      const queue = view.locator("[data-prd-queue]");
      await queue.locator("summary").click();
      assert.deepEqual(await queue.locator(".ui-prd-id").allInnerTexts(), [
        "R0.1a",
        "R0.1",
        "R1",
        "R2",
      ]);
      assert.deepEqual(
        await smallTapTargets(view, "[data-prd-queue] summary, [data-prd-queue] button"),
        [],
      );
      if (walk) await queue.screenshot({ path: path.join(walk, `queue-${width}.png`) });

      await queue.getByRole("button", { name: /^R2/ }).click();
      // The server went away mid-request: the proxy answers 502 with nothing in
      // it. The page says so in words, throws nothing, and the button works again.
      const item = "**/api/v1/projects/shop/prd/item";
      await view.route(item, (r) => r.fulfill({ status: 502, body: "" }));
      await view.getByRole("button", { name: "Build it next" }).click();
      await view.getByRole("alert").getByText(PRD_CHANGE_COPY.listFailed).waitFor();
      assert.deepEqual(stageErrors(view), []);
      await view.unroute(item);

      const sent = view.waitForRequest(
        (r) => r.method() === "POST" && r.url().endsWith("/prd/item"),
      );
      await view.getByRole("button", { name: "Build it next" }).click();
      assert.deepEqual((await sent).postDataJSON(), {
        op: "order",
        slug: "corner-shop",
        item: "R2",
        choice: "pin",
      });
      const order = view.locator('[data-item-order="pin"]');
      await order.waitFor();
      assert.match(
        await order.innerText(),
        /You pinned it; it waits for R0\.1a\. Chosen .*\d\d:30\./,
      );
      await order.getByRole("button", { name: "Leave it to Loki" }).waitFor();
      if (walk) await view.screenshot({ path: path.join(walk, `pinned-${width}.png`) });
      await view.getByRole("button", { name: "Close" }).click();
      assert.match((await next.innerText()).replace(/\s+/g, " "), /R2 .*You pinned it/);
      assert.equal(await view.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(stageErrors(view), []);
      await view.close();
    }
  } finally {
    await stage.close();
  }
  console.log("prd-queue-browser: ok");
}
void main();
