/**
 * Refresh src/lib/compute/prices.json from the providers' public pages.
 * Never types a price by hand: a SKU that cannot be read keeps its previous
 * row, and read_at moves only when at least one price was read.
 *
 *   npx tsx scripts/refresh-compute-prices.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parsePriceList, type PriceList } from "../src/lib/compute/price-list";

const FILE = resolve("src/lib/compute/prices.json");

const CLOUD_PAGES = [
  "https://www.hetzner.com/cloud/cost-optimized/",
  "https://www.hetzner.com/cloud/regular-performance/",
  "https://www.hetzner.com/cloud/general-purpose/",
];
const GEX_PAGE = "https://www.hetzner.com/dedicated-rootserver/matrix-gpu/";
const LAMBDA_PAGE = "https://lambda.ai/pricing";

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { "User-Agent": "LokiPriceRefresh/1.0", Accept: "text/html" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.text();
}

function euroAfter(html: string, name: string): { month: number | null; hour: number | null } {
  const idx = html.indexOf(name);
  if (idx < 0) return { month: null, hour: null };
  const slice = html.slice(idx, idx + 4000);
  const month = slice.match(/€\s*([0-9]+(?:\.[0-9]+)?)\s*per month/);
  const hour = slice.match(/€\s*([0-9]+(?:\.[0-9]+)?)\s*per hour/);
  return {
    month: month ? Number(month[1]) : null,
    hour: hour ? Number(hour[1]) : null,
  };
}

function parseLambda(html: string): Map<string, number> {
  const found = new Map<string, number>();
  const rows = html.matchAll(
    /data-plan="([^"]+)"[\s\S]*?data-label="PRICE\/GPU\/HR\*">\$([0-9]+(?:\.[0-9]+)?)/g,
  );
  for (const row of rows) {
    found.set(row[1]!, Number(row[2]));
  }
  return found;
}

function zurichStamp(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Zurich",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")} Europe/Zurich`;
}

async function main() {
  const current = parsePriceList(JSON.parse(readFileSync(FILE, "utf8")));
  let changed = 0;
  const cloudHtml = (
    await Promise.all(CLOUD_PAGES.map((url) => fetchText(url).catch(() => "")))
  ).join("\n");
  for (const row of current.hetzner_cloud) {
    const price = euroAfter(cloudHtml, row.name);
    if (price.month !== null) {
      row.month_eur_from = price.month;
      changed += 1;
    }
    if (price.hour !== null) row.hour_eur_from = price.hour;
    if (cloudHtml.includes(row.name)) {
      const around = cloudHtml.slice(
        cloudHtml.indexOf(row.name),
        cloudHtml.indexOf(row.name) + 800,
      );
      row.listed_not_available = /not available/i.test(around);
    }
  }

  const gexHtml = await fetchText(GEX_PAGE).catch(() => "");
  for (const row of current.hetzner_gex) {
    const price = euroAfter(gexHtml, row.name);
    if (price.month !== null) {
      row.month_eur = price.month;
      changed += 1;
    }
    if (price.hour !== null) row.hour_eur = price.hour;
    const setupSlice = gexHtml.slice(
      Math.max(0, gexHtml.indexOf(row.name)),
      gexHtml.indexOf(row.name) + 2500,
    );
    const setup = setupSlice.match(/€\s*([0-9]+(?:\.[0-9]+)?)\s*(?:setup|set-up|one-time)/i);
    if (setup) row.setup_eur = Number(setup[1]);
  }

  const lambdaHtml = await fetchText(LAMBDA_PAGE).catch(() => "");
  const lambda = parseLambda(lambdaHtml);
  for (const row of current.lambda_1x) {
    const price = lambda.get(row.name);
    if (price !== undefined) {
      row.usd_per_gpu_hour = price;
      changed += 1;
    }
  }

  if (changed === 0) {
    console.error("No price could be read. The file was left unchanged.");
    process.exit(1);
  }

  const read_at = zurichStamp();
  const next: PriceList = {
    ...current,
    read_at,
    sources: current.sources.map((source) => ({ ...source, read_at })),
  };
  writeFileSync(FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Updated ${changed} prices. read_at ${read_at}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
