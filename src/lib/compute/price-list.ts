/**
 * The compute price list: servers and GPUs a person can rent elsewhere.
 * Numbers come from `prices.json`, which a refresh script rewrites from the
 * providers' public pages. Nothing here types a price by hand, and euros
 * and dollars are never converted.
 */
import priceFile from "./prices.json";

export const PRICE_STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export type PriceSource = {
  id: string;
  name: string;
  url: string;
  read_at: string;
};

export type HetznerCloudPrice = {
  provider: string;
  family: string;
  name: string;
  cores: number;
  arch: string;
  ram_gb: number;
  disk_gb: number;
  month_eur_from: number;
  hour_eur_from: number;
  listed_not_available: boolean;
  vat: string;
  url: string;
};

export type HetznerGexPrice = {
  provider: string;
  name: string;
  purpose: string;
  cores: number;
  cpu: string;
  ram_gb: number;
  gpu: string;
  n_gpu: number;
  vram_gb: number;
  month_eur: number;
  hour_eur: number;
  setup_eur: number;
  vat: string;
  url: string;
};

export type LambdaPrice = {
  provider: string;
  name: string;
  vram_gb: number;
  vcpus: number;
  ram: string;
  storage: string;
  usd_per_gpu_hour: number;
  vat: string;
  url: string;
  instance: string;
};

export type PriceList = {
  read_at: string;
  sources: PriceSource[];
  hetzner_cloud: HetznerCloudPrice[];
  hetzner_gex: HetznerGexPrice[];
  lambda_1x: LambdaPrice[];
};

export type LoadedPrices = PriceList & {
  stale: boolean;
  staleLabel: string | null;
  readAtDate: Date | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Parse the first calendar day out of a read_at stamp. */
export function parseReadAt(readAt: string): Date | null {
  const iso = readAt.match(/(\d{4}-\d{2}-\d{2})/);
  if (!iso) return null;
  const date = new Date(`${iso[1]}T12:00:00Z`);
  return Number.isFinite(date.getTime()) ? date : null;
}

export function formatPriceDate(readAt: string): string {
  const date = parseReadAt(readAt);
  if (!date) return readAt;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function priceIsStale(readAt: string, now = new Date()): boolean {
  const date = parseReadAt(readAt);
  if (!date) return true;
  return now.getTime() - date.getTime() > PRICE_STALE_AFTER_MS;
}

export function stalePriceLabel(readAt: string, now = new Date()): string | null {
  if (!priceIsStale(readAt, now)) return null;
  return `price from ${formatPriceDate(readAt)}`;
}

function parseCloud(row: unknown): HetznerCloudPrice | null {
  if (!isRecord(row)) return null;
  const name = asString(row.name);
  const month = asNumber(row.month_eur_from);
  const cores = asNumber(row.cores);
  const ram = asNumber(row.ram_gb);
  const disk = asNumber(row.disk_gb);
  const url = asString(row.url);
  if (!name || month === null || cores === null || ram === null || disk === null || !url)
    return null;
  return {
    provider: asString(row.provider) ?? "Hetzner Cloud",
    family: asString(row.family) ?? "",
    name,
    cores,
    arch: asString(row.arch) ?? "",
    ram_gb: ram,
    disk_gb: disk,
    month_eur_from: month,
    hour_eur_from: asNumber(row.hour_eur_from) ?? 0,
    listed_not_available: row.listed_not_available === true,
    vat: asString(row.vat) ?? "excl. VAT",
    url,
  };
}

function parseGex(row: unknown): HetznerGexPrice | null {
  if (!isRecord(row)) return null;
  const name = asString(row.name);
  const month = asNumber(row.month_eur);
  const gpu = asString(row.gpu);
  const url = asString(row.url);
  const ram = asNumber(row.ram_gb);
  const vram = asNumber(row.vram_gb);
  if (!name || month === null || !gpu || !url || ram === null || vram === null) return null;
  return {
    provider: asString(row.provider) ?? "Hetzner dedicated (GEX)",
    name,
    purpose: asString(row.purpose) ?? "",
    cores: asNumber(row.cores) ?? 0,
    cpu: asString(row.cpu) ?? "",
    ram_gb: ram,
    gpu,
    n_gpu: asNumber(row.n_gpu) ?? 1,
    vram_gb: vram,
    month_eur: month,
    hour_eur: asNumber(row.hour_eur) ?? 0,
    setup_eur: asNumber(row.setup_eur) ?? 0,
    vat: asString(row.vat) ?? "excl. VAT",
    url,
  };
}

function parseLambda(row: unknown): LambdaPrice | null {
  if (!isRecord(row)) return null;
  const name = asString(row.name);
  const price = asNumber(row.usd_per_gpu_hour);
  const url = asString(row.url);
  const vram = asNumber(row.vram_gb);
  if (!name || price === null || !url || vram === null) return null;
  return {
    provider: asString(row.provider) ?? "Lambda",
    name,
    vram_gb: vram,
    vcpus: asNumber(row.vcpus) ?? 0,
    ram: asString(row.ram) ?? "",
    storage: asString(row.storage) ?? "",
    usd_per_gpu_hour: price,
    vat: asString(row.vat) ?? "plus sales tax/VAT",
    url,
    instance: asString(row.instance) ?? "1x",
  };
}

export function parsePriceList(raw: unknown): PriceList {
  if (!isRecord(raw)) {
    return { read_at: "", sources: [], hetzner_cloud: [], hetzner_gex: [], lambda_1x: [] };
  }
  const sources = Array.isArray(raw.sources)
    ? raw.sources.flatMap((row) => {
        if (!isRecord(row)) return [];
        const id = asString(row.id);
        const name = asString(row.name);
        const url = asString(row.url);
        const read_at = asString(row.read_at) ?? asString(raw.read_at) ?? "";
        if (!id || !name || !url) return [];
        return [{ id, name, url, read_at }];
      })
    : [];
  return {
    read_at: asString(raw.read_at) ?? "",
    sources,
    hetzner_cloud: Array.isArray(raw.hetzner_cloud)
      ? raw.hetzner_cloud.flatMap((row) => {
          const parsed = parseCloud(row);
          return parsed ? [parsed] : [];
        })
      : [],
    hetzner_gex: Array.isArray(raw.hetzner_gex)
      ? raw.hetzner_gex.flatMap((row) => {
          const parsed = parseGex(row);
          return parsed ? [parsed] : [];
        })
      : [],
    lambda_1x: Array.isArray(raw.lambda_1x)
      ? raw.lambda_1x.flatMap((row) => {
          const parsed = parseLambda(row);
          return parsed ? [parsed] : [];
        })
      : [],
  };
}

export function loadPriceList(now = new Date(), raw: unknown = priceFile): LoadedPrices {
  const list = parsePriceList(raw);
  return {
    ...list,
    stale: priceIsStale(list.read_at, now),
    staleLabel: stalePriceLabel(list.read_at, now),
    readAtDate: parseReadAt(list.read_at),
  };
}

/** Servers sized like Falkenstein (CX43, 16 GB) or bigger. Sorted in euros only. */
export function serversLikeFalkensteinOrBigger(list: PriceList): HetznerCloudPrice[] {
  return list.hetzner_cloud
    .filter((row) => row.ram_gb >= 16)
    .slice()
    .sort((a, b) => a.month_eur_from - b.month_eur_from || a.name.localeCompare(b.name));
}

export function cheapestLambdaGpu(list: PriceList): LambdaPrice | null {
  const rows = list.lambda_1x.slice().sort((a, b) => a.usd_per_gpu_hour - b.usd_per_gpu_hour);
  return rows[0] ?? null;
}

export function matchLambdaPrice(model: string, list: PriceList | null): LambdaPrice | null {
  if (!list) return null;
  const needle = model
    .replace(/^NVIDIA\s+/i, "")
    .trim()
    .toLowerCase();
  return (
    list.lambda_1x.find(
      (row) =>
        row.name
          .replace(/^NVIDIA\s+/i, "")
          .trim()
          .toLowerCase() === needle,
    ) ?? null
  );
}

export function formatEur(amount: number): string {
  return `€ ${amount.toLocaleString("en-GB", { minimumFractionDigits: amount % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
}

export function formatUsd(amount: number): string {
  return `$ ${amount.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function sourceLine(list: LoadedPrices): string {
  const names = list.sources.map((s) => s.name).join(" and ") || "Hetzner and Lambda";
  const when = list.read_at || "a time that was not recorded";
  const stale = list.staleLabel ? ` ${list.staleLabel}.` : "";
  return `Prices read from ${names} on ${when}, not live.${stale} Loki earns nothing from these links.`;
}
