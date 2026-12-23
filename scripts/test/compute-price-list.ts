// Price loader: source, read time, no currency conversion, stale label.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  cheapestLambdaGpu,
  formatEur,
  formatUsd,
  loadPriceList,
  parsePriceList,
  priceIsStale,
  serversLikeFalkensteinOrBigger,
  sourceLine,
  stalePriceLabel,
} from "../../src/lib/compute/price-list";

const raw = JSON.parse(readFileSync("src/lib/compute/prices.json", "utf8"));
const list = loadPriceList(new Date("2026-12-23T12:00:00Z"), raw);

assert.ok(list.hetzner_cloud.length >= 3, "cloud sizes are in the file");
assert.ok(list.hetzner_gex.length === 4, "all four GEX models");
assert.ok(list.lambda_1x.length >= 3, "Lambda GPU hours");
assert.ok(list.read_at, "read_at is present");
assert.ok(list.sources.length >= 3, "each provider is a source");

const servers = serversLikeFalkensteinOrBigger(list);
assert.ok(servers.every((row) => row.ram_gb >= 16));
assert.ok(servers.some((row) => row.name === "CX43"));
for (let i = 1; i < servers.length; i++) {
  assert.ok(
    servers[i]!.month_eur_from >= servers[i - 1]!.month_eur_from,
    "euros sorted on their own",
  );
}

const cheap = cheapestLambdaGpu(list);
assert.ok(cheap);
assert.equal(typeof cheap!.usd_per_gpu_hour, "number");

assert.equal(formatEur(16.49).includes("€"), true);
assert.equal(formatUsd(1.29).includes("$"), true);
assert.equal(formatEur(16.49).includes("$"), false, "euros are not converted");
assert.equal(formatUsd(1.29).includes("€"), false, "dollars are not converted");

assert.equal(
  priceIsStale("2026-12-10 08:07–08:08 Europe/Zurich", new Date("2026-12-23T12:00:00Z")),
  true,
);
assert.equal(
  priceIsStale("2026-12-20 08:07 Europe/Zurich", new Date("2026-12-23T12:00:00Z")),
  false,
);
assert.match(
  stalePriceLabel("2026-12-10 08:07 Europe/Zurich", new Date("2026-12-23T12:00:00Z")) ?? "",
  /price from 10 Dec 2026/,
);
assert.equal(
  stalePriceLabel("2026-12-20 08:07 Europe/Zurich", new Date("2026-12-23T12:00:00Z")),
  null,
);

const line = sourceLine(list);
assert.match(line, /Loki earns nothing from these links/);
assert.doesNotMatch(line, /provider/i);
assert.match(line, /not live/);

const empty = parsePriceList({});
assert.deepEqual(empty.hetzner_cloud, []);
assert.equal(loadPriceList(new Date(), {}).stale, true);

console.log("compute-price-list: ok");
