/**
 * The marketplace: one person's computer, used by another for an agreed time.
 * The rules, with no database in them.
 *
 * Loki never holds, moves or promises money. A priced listing carries the
 * owner's own OrangeCat page; the owner says when the payment arrived, and
 * only then does access start.
 */
import { GUEST_WORK_COPY, sealWords } from "@/config/guest-work";
import type { SealReport } from "@/lib/guest-work/contract";
import { isLegacyMachineId, MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import type { MachineInfo } from "@/lib/machine-info";

/** Agreeing is recorded with this. A change to the rules' meaning needs a new one. */
export const RULES_VERSION = "2026-12-24";
export const RULES_PATH = "/terms/marketplace";

export const LISTINGS_PER_PERSON = 10;
/** Requests one person may have open at a time, and send in a day. */
export const OPEN_ASKS_PER_PERSON = 5;
export const ASKS_PER_DAY = 20;
export const REPORTS_PER_DAY = 10;
export const MAX_HOURS = 30 * 24;
/** CHF 1,000 an hour or a day: past this it is a slip of the finger. */
export const MAX_RAPPEN = 100_000;
/** A listing whose computer has been silent for longer is not shown. */
export const HIDE_AFTER_MS = 7 * 86_400_000;
/** A grant that was cut off half-way may be tried again after this. */
export const STUCK_START_MS = 2 * 60_000;

export type Side = "owner" | "guest";
export type PriceUnit = "free" | "hour" | "day";
export type Price = { unit: PriceUnit; rappen: number };

export const priceUnitOf = (unit: string): PriceUnit =>
  unit === "hour" || unit === "day" ? unit : "free";

export function chf(rappen: number): string {
  return `CHF ${rappen % 100 === 0 ? rappen / 100 : (rappen / 100).toFixed(2)}`;
}

export function priceWords(price: Price): string {
  if (price.unit === "free") return "Free";
  return `${chf(price.rappen)} ${price.unit === "hour" ? "an hour" : "a day"}`;
}

export function lengthWords(hours: number): string {
  const [n, unit] = hours % 24 === 0 ? [hours / 24, "day"] : [hours, "hour"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** A length that can be asked for: whole hours, whole days where the day is priced. */
export function lengthAllowed(price: Price, hours: number, maxHours: number): boolean {
  if (!Number.isInteger(hours) || hours < 1 || hours > maxHours) return false;
  return price.unit !== "day" || hours % 24 === 0;
}

const LENGTHS = [1, 2, 4, 8, 12, 24, 48, 72, 168, 336, MAX_HOURS];

/** The lengths a form offers, up to the listing's own limit. */
export function lengthChoices(price: Price, maxHours: number): number[] {
  const all = [...new Set([...LENGTHS, maxHours])].sort((a, b) => a - b);
  return all.filter((hours) => lengthAllowed(price, hours, maxHours));
}

/** What the whole time costs, in rappen. */
export function totalRappen(price: Price, hours: number): number {
  if (price.unit === "free") return 0;
  return price.rappen * (price.unit === "hour" ? hours : hours / 24);
}

/** An OrangeCat page and nothing else, or null. */
export function orangeCatPage(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const home = url.hostname === "orangecat.ch" || url.hostname === "www.orangecat.ch";
  if (url.protocol !== "https:" || !home || url.port || url.username || url.password) return null;
  return url.pathname.length > 1 ? url.href : null;
}

export type ListingInput = {
  title: string;
  goodFor: string;
  maxHours: number;
  price: Price;
  payUrl: string | null;
};

/** The listing as it may be saved, or the one thing to change. */
export function readListing(
  input: ListingInput,
): { ok: true; value: ListingInput } | { ok: false; why: string } {
  const no = (why: string) => ({ ok: false, why }) as const;
  const title = input.title.trim();
  if (title.length < 3) return no("Give it a title of at least three letters.");
  const { unit } = input.price;
  const { maxHours } = input;
  if (!Number.isInteger(maxHours) || maxHours < 1 || maxHours > MAX_HOURS)
    return no("Choose a limit between one hour and 30 days.");
  if (unit === "day" && maxHours % 24 !== 0)
    return no("With a price per day, the limit is in whole days.");
  const rappen = unit === "free" ? 0 : input.price.rappen;
  if (unit !== "free" && (!Number.isInteger(rappen) || rappen < 1 || rappen > MAX_RAPPEN))
    return no("Set a price between CHF 0.01 and CHF 1000, or choose Free.");
  const typed = unit === "free" ? "" : (input.payUrl?.trim() ?? "");
  const payUrl = typed ? orangeCatPage(typed) : null;
  if (typed && !payUrl)
    return no("The way to pay is your own page on OrangeCat. It starts with https://orangecat.ch/");
  return {
    ok: true,
    value: { title, goodFor: input.goodFor.trim(), maxHours, price: { unit, rappen }, payUrl },
  };
}

/** What a stranger may read about a computer, field by field: never its name or id. */
export type MachineFacts = {
  cores: number | null;
  memoryMb: number | null;
  diskMb: number | null;
  graphics: string[];
  system: string | null;
};

const SYSTEMS: Record<string, string> = { linux: "Linux", darwin: "macOS", win32: "Windows" };

export function machineFacts(info: Partial<MachineInfo> | null | undefined): MachineFacts {
  const size = (n: unknown) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : null);
  return {
    cores: size(info?.cpus),
    memoryMb: size(info?.memTotalMb),
    diskMb: size(info?.diskTotalMb),
    graphics: (info?.gpus ?? []).slice(0, 4).map((gpu) => gpu.name.slice(0, 80)),
    system: SYSTEMS[info?.platform ?? ""] ?? null,
  };
}

const gb = (mb: number) => `${Math.max(1, Math.round(mb / 1024))} GB`;

/** The facts as rows; what the computer did not report is left out. */
export function factRows(facts: MachineFacts): { label: string; value: string }[] {
  const rows: [string, string | null][] = [
    ["Graphics", facts.graphics.join(", ") || null],
    ["Memory", facts.memoryMb === null ? null : gb(facts.memoryMb)],
    ["Processor", facts.cores === null ? null : `${facts.cores} cores`],
    ["Disk", facts.diskMb === null ? null : gb(facts.diskMb)],
    ["System", facts.system],
  ];
  return rows.flatMap(([label, value]) => (value ? [{ label, value }] : []));
}

/** What access really is today (lib/guest-work): said before anyone asks or pays. */
export const GUESTS_GET = [
  "You run commands there, each for up to 30 minutes, with a public repository if you like.",
  "They get part of the computer: at most half its processor and 6 GB of its memory. The graphics card cannot be used yet.",
  "They start while the owner is not using the computer, so there can be a wait.",
];

/** The one line in a list. No graphics card: a guest's work cannot use it yet. */
export function factsLine(facts: MachineFacts): string {
  return [
    facts.memoryMb === null ? null : `${gb(facts.memoryMb)} memory`,
    facts.cores === null ? null : `${facts.cores} cores`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** A name for strangers. An account named after its address keeps the address to itself. */
export function publicName(person: { name: string | null; username: string | null }): string {
  const name = person.name?.trim();
  if (name && !name.includes("@")) return name;
  const username = person.username?.trim();
  return username && !username.includes("@") ? username : "Someone on Loki";
}

/** Why a computer cannot take other people's work now, in one sentence; null when it can. */
export function computerProblem(
  machine: {
    machineId: string;
    channel: string;
    lastSeenAt: Date;
    guestsOnAt: Date | null;
    guestSeal: SealReport | null;
  } | null,
  guestWorkOpen: boolean,
  now: number,
): string | null {
  if (!machine) return "That computer is not on your account.";
  if (machine.channel !== "local") return "Loki Cloud is not your own computer.";
  if (isLegacyMachineId(machine.machineId))
    return "Loki on this computer is too old to take other people’s work. Update it first.";
  if (now - machine.lastSeenAt.getTime() > MACHINE_ONLINE_MS)
    return "This computer has not been seen lately. Turn it on and open Loki there first.";
  if (!guestWorkOpen)
    return "Computers cannot take other people’s work yet. Your listing is kept as a draft.";
  const { guestsOnAt, guestSeal } = machine;
  if (!guestsOnAt)
    return `Turn on “${GUEST_WORK_COPY.owner.on}” for this computer on Compute, under Share. Loki tests it there first.`;
  // A report about an earlier switch-on says nothing about this one.
  const seal = guestSeal?.check === guestsOnAt.getTime() ? guestSeal : null;
  if (!seal?.ready) return sealWords(true, seal, true);
  return null;
}

/** What is still missing in the listing itself before others may see it. */
export function listingProblem(listing: {
  goodFor: string;
  price: Price;
  payUrl: string | null;
  blocked: boolean;
}): string | null {
  if (listing.blocked) return "Loki paused this listing, so it cannot be published.";
  if (!listing.goodFor.trim()) return "Say what the computer is good for, then publish.";
  if (listing.price.unit !== "free" && !listing.payUrl)
    return "Add your OrangeCat page, so people know where to pay you.";
  return null;
}

/**
 *   asked ──► accepted (priced: waits for the payment) ──► active ──► ended
 *     │  └──────────── free: at once ───────────────────────┘
 *     └──► declined (owner) or withdrawn (guest), also from accepted
 *
 * "starting" is the moment the access is being made; it reads as the state
 * before it. An active one whose time is up, or whose share was ended
 * somewhere else, reads as ended.
 */
export type AskState =
  "asked" | "accepted" | "starting" | "active" | "declined" | "withdrawn" | "ended";
export type ShownAskState = Exclude<AskState, "starting">;
export type AskAct = "accept" | "decline" | "paid" | "withdraw" | "end";

export function shownState(
  ask: { state: string; priceUnit: string; endsAt: Date | null; shareRevoked: boolean },
  now: number,
): ShownAskState {
  switch (ask.state) {
    case "starting":
      return ask.priceUnit === "free" ? "asked" : "accepted";
    case "active":
      return ask.shareRevoked || (ask.endsAt !== null && ask.endsAt.getTime() <= now)
        ? "ended"
        : "active";
    case "asked":
    case "accepted":
    case "declined":
    case "withdrawn":
      return ask.state;
    default:
      return "ended";
  }
}

/** What each side can do now. */
export function actsFor(side: Side, state: ShownAskState): AskAct[] {
  if (state === "active") return ["end"];
  if (side === "guest") return state === "asked" || state === "accepted" ? ["withdraw"] : [];
  if (state === "asked") return ["accept", "decline"];
  if (state === "accepted") return ["paid", "decline"];
  return [];
}
