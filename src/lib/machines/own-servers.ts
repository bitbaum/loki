/**
 * The servers a person rents, as Compute shows them: those read from their
 * Hetzner account, called what the person calls them, and those at any other
 * company, which are only what the person typed. Pure.
 */
import type { OwnServerRow } from "@/db/schema/own-servers";
import { MACHINE_NAME_MAX, MACHINE_NOTE_MAX } from "./names";
import { plainFact } from "./profile";
import { serverPrice, serverSize, type ComputeServer } from "./providers";

export type ServerProvider = "hetzner" | "own";
export const SERVER_CURRENCIES = ["EUR", "CHF", "USD", "GBP"] as const;
export type ServerCurrency = (typeof SERVER_CURRENCIES)[number];
/** More than anyone types by hand; a stop for a script. */
export const OWN_SERVERS_MAX = 50;
/** The largest figure each field takes. */
export const SERVER_LIMITS = { cores: 1024, memoryGb: 24_576, diskGb: 1_000_000, price: 100_000 };

/** Everything a person may say about a server of theirs at another company. */
export type OwnServerFields = {
  name: string;
  note: string | null;
  company: string | null;
  place: string | null;
  cores: number | null;
  memoryGb: number | null;
  diskGb: number | null;
  graphics: string | null;
  priceCents: number | null;
  currency: ServerCurrency | null;
};

export type ServerView = {
  /** Its address on Compute: /compute/machines/<key>. */
  key: string;
  provider: ServerProvider;
  name: string;
  /** What Hetzner calls it, when the person calls it something else. */
  ownName: string | null;
  /** The name the person gave it, or null. */
  chosen: string | null;
  note: string | null;
  company: string | null;
  place: string | null;
  size: string;
  graphics: string | null;
  price: string | null;
  /** unknown: Loki cannot see it. */
  state: "running" | "off" | "busy" | "unknown";
  /** Loki runs on this server (its name is a connected machine's). */
  usedByLoki: boolean;
  /** That machine's own key on Compute, when this account sees it. */
  machineKey: string | null;
  facts: { label: string; value: string }[];
  /** What was typed, to change it; null for a server Loki reads. */
  fields: OwnServerFields | null;
};

export const serverKey = (provider: ServerProvider, id: string | number): string =>
  `${provider}:${id}`;

/** "hetzner:123" or "own:<id>"; null for anything else. */
export function readServerKey(key: string): { provider: ServerProvider; id: string } | null {
  const [, provider, id] = /^(hetzner|own):([A-Za-z0-9-]{1,64})$/.exec(key) ?? [];
  return id ? { provider: provider as ServerProvider, id } : null;
}

const IPV4_RE = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

/** One-line command run on any Linux server to install & pair the Loki agent. */
export function serverInstallCommand(appUrl: string): string {
  const base = appUrl.replace(/\/+$/, "");
  return `curl -fsSL ${base}/api/agent/install | node - init`;
}

/**
 * Guided SSH command run inside the user's OWN laptop terminal (so Loki's
 * central servers never touch or store a tenant's SSH keys or root passwords).
 * Returns null if `ipv4` is missing or not a strict dotted-quad IPv4 address.
 */
export function serverSshConnectCommand(
  ipv4: string | null | undefined,
  appUrl: string,
): string | null {
  const ip = ipv4?.trim() ?? "";
  if (!IPV4_RE.test(ip)) return null;
  const install = serverInstallCommand(appUrl).replace(/'/g, "'\\''");
  return `ssh -t root@${ip} '${install}'`;
}

/** Cloud-init snippet for newly created Hetzner/VPS boxes so they boot Loki-ready with zero SSH. */
export function serverCloudInitYaml(appUrl: string): string {
  const base = appUrl.replace(/\/+$/, "");
  return [
    "#cloud-config",
    "package_update: true",
    "packages:",
    "  - curl",
    "  - nodejs",
    "runcmd:",
    `  - curl -fsSL ${base}/api/agent/install | node - init`,
  ].join("\n");
}

type Row = Omit<OwnServerRow, "userId" | "createdAt" | "updatedAt">;

const same = (a: string | null, b: string) => a?.trim().toLowerCase() === b.trim().toLowerCase();

/** Another server that was already given this name. */
export const serverNameTaken = (rows: readonly Row[], key: string, name: string): boolean =>
  rows.some((r) => serverKey(r.provider, r.serverId) !== key && same(r.name, name));

const factsOf = (s: {
  company: string | null;
  place: string | null;
  cores: number | null;
  memoryGb: number | null;
  diskGb: number | null;
  graphics: string | null;
  price: string | null;
}): ServerView["facts"] =>
  (
    [
      ["Company", s.company],
      ["Place", s.place],
      ["Processor", s.cores === null ? null : s.cores === 1 ? "1 core" : `${s.cores} cores`],
      ["Memory", s.memoryGb === null ? null : `${s.memoryGb} GB`],
      ["Disk", s.diskGb === null ? null : `${s.diskGb} GB`],
      ["Graphics", s.graphics],
      ["Price", s.price],
    ] as const
  ).flatMap(([label, value]) => (value ? [{ label, value }] : []));

/** One server of the person's Hetzner account, with the name and note they gave it. */
export function hetznerView(
  server: ComputeServer,
  rows: readonly Row[],
  loki: { usedByLoki: boolean; machineKey: string | null },
): ServerView {
  const said = rows.find((r) => r.provider === "hetzner" && r.serverId === String(server.id));
  const chosen = said?.name?.trim() || null;
  const price = serverPrice(server);
  const graphics = server.gpus?.map((g) => g.name).join(", ") || null;
  return {
    key: serverKey("hetzner", server.id),
    provider: "hetzner",
    name: chosen ?? server.name,
    ownName: chosen && chosen !== server.name ? server.name : null,
    chosen,
    note: said?.note ?? null,
    company: "Hetzner",
    place: server.place,
    size: serverSize(server),
    graphics,
    price,
    state: server.state,
    ...loki,
    facts: factsOf({ ...server, company: "Hetzner", graphics, price }),
    fields: null,
  };
}

const currencyOf = (raw: string | null): ServerCurrency | null =>
  SERVER_CURRENCIES.find((c) => c === raw) ?? null;

/** The servers the person typed in themselves. */
export function typedServers(rows: readonly Row[]): ServerView[] {
  return rows
    .filter((r) => r.provider === "own")
    .map((r) => {
      const { note, company, place, cores, memoryGb, diskGb, graphics, priceCents } = r;
      const currency = currencyOf(r.currency);
      const name = r.name?.trim() || "Server";
      const base: ComputeServer = {
        id: r.serverId,
        name,
        place: place ?? "",
        cores,
        memoryGb,
        diskGb,
        state: "running",
        ipv4: null,
        monthlyPrice:
          priceCents !== null && currency ? { amount: priceCents / 100, currency } : null,
      };
      const price = priceCents === 0 ? "Free" : serverPrice(base);
      return {
        key: serverKey("own", r.serverId),
        provider: "own" as const,
        name,
        ownName: null,
        chosen: name,
        note,
        company,
        place,
        size: serverSize(base),
        graphics,
        price,
        state: "unknown" as const,
        usedByLoki: false,
        machineKey: null,
        facts: factsOf({ company, place, cores, memoryGb, diskGb, graphics, price }),
        fields: {
          name,
          note,
          company,
          place,
          cores,
          memoryGb,
          diskGb,
          graphics,
          priceCents,
          currency,
        },
      };
    });
}

/** The servers with a card of their own on Compute. One whose machine is shown
 *  there already (Loki Cloud, a connected server) counts once, as that machine. */
export const rentedOnly = (view: {
  servers: { connected: false } | { connected: true; ok: boolean; list?: ServerView[] };
  typedServers?: ServerView[];
}): ServerView[] => [
  ...((view.servers.connected && view.servers.list) || []).filter((s) => s.machineKey === null),
  ...(view.typedServers ?? []),
];

/** The form as it is typed: every field is text. */
export type ServerForm = Record<
  | "name"
  | "note"
  | "company"
  | "place"
  | "cores"
  | "memoryGb"
  | "diskGb"
  | "graphics"
  | "price"
  | "currency",
  string
>;

export const formOf = (f: OwnServerFields | null): ServerForm => ({
  name: f?.name ?? "",
  note: f?.note ?? "",
  company: f?.company ?? "",
  place: f?.place ?? "",
  cores: f?.cores?.toString() ?? "",
  memoryGb: f?.memoryGb?.toString() ?? "",
  diskGb: f?.diskGb?.toString() ?? "",
  graphics: f?.graphics ?? "",
  price: f?.priceCents == null ? "" : (f.priceCents / 100).toString(),
  currency: f?.currency ?? "EUR",
});

type Read = { ok: true; fields: OwnServerFields } | { ok: false; error: string };

/** What was typed, as it is kept, or what is wrong with it in one sentence. */
export function readServerForm(form: ServerForm): Read {
  const name = plainFact(form.name, MACHINE_NAME_MAX);
  if (!name)
    return {
      ok: false,
      error: form.name.trim()
        ? "That name cannot be used. Try letters and numbers."
        : "Give the server a name.",
    };
  const wrong: string[] = [];
  const figure = (raw: string, what: string, max: number, whole: boolean): number | null => {
    const text = raw.trim().replace(",", ".");
    if (!text) return null;
    const n = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
    if (!Number.isFinite(n) || n > max || (whole && (!Number.isInteger(n) || n === 0))) {
      wrong.push(
        `${what} must be a ${whole ? "whole number" : "number"} up to ${max.toLocaleString("en")}.`,
      );
      return null;
    }
    return n;
  };
  const cores = figure(form.cores, "Cores", SERVER_LIMITS.cores, true);
  const memoryGb = figure(form.memoryGb, "Memory", SERVER_LIMITS.memoryGb, false);
  const diskGb = figure(form.diskGb, "Disk", SERVER_LIMITS.diskGb, true);
  const price = figure(form.price, "The price", SERVER_LIMITS.price, false);
  const currency = currencyOf(form.currency);
  if (price !== null && !currency) wrong.push("Choose the currency of the price.");
  if (wrong[0]) return { ok: false, error: wrong[0] };
  return {
    ok: true,
    fields: {
      name,
      note: form.note.trim().slice(0, MACHINE_NOTE_MAX) || null,
      company: plainFact(form.company, 60) ?? null,
      place: plainFact(form.place, 60) ?? null,
      cores,
      memoryGb,
      diskGb,
      graphics: plainFact(form.graphics, 80) ?? null,
      priceCents: price === null ? null : Math.round(price * 100),
      currency: price === null ? null : currency,
    },
  };
}
