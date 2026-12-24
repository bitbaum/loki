/**
 * The marketplace, in a real browser: what others offer, one offer with its
 * request form, and one's own offers and requests. Fits a phone, and every
 * control is one a finger can hit.
 *
 *   WALK_DIR=/tmp/shots npx tsx scripts/test/compute-market-browser.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { MarketView } from "../../src/lib/compute/market-view";
import { openStage, smallTapTargets, stageErrors } from "./lib/render-fixture";

const WALK_DIR = process.env.WALK_DIR;
const at = new Date(Date.now() - 60_000).toISOString();
const market: MarketView = {
  emailConfirmed: true,
  agreed: [],
  listings: [
    {
      id: "l1",
      title: "Quiet workstation in Zurich",
      goodFor: "Long test runs and builds.",
      line: "16 cores · 64 GB memory",
      facts: [
        { label: "Processor", value: "16 cores" },
        { label: "Memory", value: "64 GB" },
      ],
      reportedAt: at,
      price: { unit: "hour", rappen: 80 },
      priceWords: "CHF 0.80 an hour",
      maxHours: 48,
      owner: "Mira",
      ownerHref: null,
      online: true,
      mine: false,
    },
    {
      id: "l2",
      title: "Old laptop, free to use",
      goodFor: "Small scripts.",
      line: "4 cores · 16 GB memory",
      facts: [{ label: "Memory", value: "16 GB" }],
      reportedAt: at,
      price: { unit: "free", rappen: 0 },
      priceWords: "Free",
      maxHours: 24,
      owner: "Ben",
      ownerHref: null,
      online: false,
      mine: false,
    },
  ],
  mine: [
    {
      id: "m1",
      title: "My studio desktop",
      goodFor: "Builds.",
      maxHours: 24,
      price: { unit: "day", rappen: 900 },
      priceWords: "CHF 9 a day",
      payUrl: "https://orangecat.ch/pay/example",
      state: "live",
      computer: "Dell Latitude 5420",
      blocked: null,
      problem: null,
    },
  ],
  asks: [
    {
      id: "a1",
      side: "owner",
      title: "My studio desktop",
      who: "Ana",
      length: "2 days",
      cost: "CHF 18",
      note: "I want to run the tests of my shop.",
      state: "asked",
      answer: null,
      payUrl: null,
      endsAt: null,
      useHref: null,
      acts: ["accept", "decline"],
    },
  ],
  computers: [
    { id: "c1", name: "Dell Latitude 5420", line: "8 cores · 15 GB memory", listed: false },
  ],
};
const more = {
  prices: {
    readAt: at,
    stale: false,
    staleLabel: null,
    sources: [],
    servers: [],
    gpuServers: [],
    gpusByHour: [],
  },
  salesOpen: true,
  marketplaceOpen: true,
  sharingOpen: true,
  market,
  lokiCloud: [],
  offers: [],
  perks: [],
  emailOptIn: false,
  perkAdvice: null,
};

async function main() {
  const stage = await openStage({
    label: "compute-market",
    entry: `import{MorePowerPage}from'./src/components/redesign/marketplace/MorePowerPage';
      import{ListingPage}from'./src/components/redesign/marketplace/ListingPage';
      window.stage={more:()=><MorePowerPage key={Math.random()}/>,
        listing:(p)=><ListingPage key={Math.random()} {...p}/>};`,
    routes: { "/api/compute/more": more },
  });
  if (!stage) return;
  try {
    for (const view of [
      { name: "390-dark", width: 390, height: 844, theme: "dark" },
      { name: "390-light", width: 390, height: 844, theme: "light" },
      { name: "1280-dark", width: 1280, height: 900, theme: "dark" },
    ] as const) {
      const page = await stage.page(view);
      const check = async (name: string) => {
        await page.waitForTimeout(300);
        if (WALK_DIR) {
          fs.mkdirSync(WALK_DIR, { recursive: true });
          await page.screenshot({
            path: path.join(WALK_DIR, `market-${name}-${view.name}.png`),
            fullPage: true,
          });
        }
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
          ),
          `${view.name}: ${name} does not scroll sideways`,
        );
        if (view.width === 390)
          assert.deepEqual(
            await smallTapTargets(
              page,
              "button:not(.ui-switch, .ui-listrow-hit), input:not([type=checkbox]), textarea, select",
            ),
            [],
            `${view.name}: ${name}`,
          );
      };
      await stage.mount(page, "more");
      await page.getByText("Quiet workstation in Zurich").waitFor();
      await check("browse");
      await page.evaluate(() => Object.assign(window, { stageQuery: "tab=offer" }));
      await stage.mount(page, "more");
      await page.getByText("My studio desktop").first().waitFor();
      await check("offer");
      await stage.mount(page, "listing", {
        listing: market.listings[0],
        emailConfirmed: true,
        agreed: false,
        ask: null,
      });
      await page.getByText("Quiet workstation in Zurich").first().waitFor();
      await check("listing");
      assert.deepEqual(stageErrors(page), []);
      await page.close();
    }
  } finally {
    await stage.close();
  }
  console.log("compute-market-browser: ok");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
