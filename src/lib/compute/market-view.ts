/**
 * What the marketplace sends to a browser, built field by field: a stranger
 * learns the owner's public name and what the computer reported, never an
 * address, a computer's id or its name.
 */
import { listAsks } from "@/db/queries/compute-asks";
import {
  getLiveListing,
  listLiveListings,
  listOwnListings,
  marketStanding,
  type PublicListingRow,
} from "@/db/queries/compute-listings";
import { listMachines } from "@/db/queries/machines";
import { knownMachines, MACHINE_ONLINE_MS } from "@/lib/machines/identity";
import { computerSharingOpen } from "@/lib/machines/shares";
import { publicProfileHref } from "@/lib/profile-visibility";
import {
  actsFor,
  chf,
  computerProblem,
  factRows,
  factsLine,
  lengthWords,
  listingProblem,
  machineFacts,
  priceUnitOf,
  priceWords,
  publicName,
  shownState,
  type AskAct,
  type Price,
  type ShownAskState,
  type Side,
} from "./market";

export type ListingView = {
  id: string;
  title: string;
  goodFor: string;
  line: string;
  facts: { label: string; value: string }[];
  reportedAt: string;
  price: Price;
  priceWords: string;
  maxHours: number;
  owner: string;
  ownerHref: string | null;
  online: boolean;
  mine: boolean;
};

export type OwnListingView = {
  id: string;
  title: string;
  goodFor: string;
  maxHours: number;
  price: Price;
  priceWords: string;
  payUrl: string | null;
  state: "draft" | "live" | "paused";
  computer: string;
  /** Why Loki paused it, or null. */
  blocked: string | null;
  /** Why it cannot be published now, or null. */
  problem: string | null;
};

export type AskView = {
  id: string;
  side: Side;
  title: string;
  who: string;
  length: string;
  cost: string;
  note: string | null;
  state: ShownAskState;
  answer: string | null;
  /** Only for the person who has to pay, and only once the owner said yes. */
  payUrl: string | null;
  endsAt: string | null;
  /** Where the guest runs work, while access lasts. */
  useHref: string | null;
  acts: AskAct[];
};

export type MarketView = {
  emailConfirmed: boolean;
  agreed: Side[];
  listings: ListingView[];
  mine: OwnListingView[];
  asks: AskView[];
  computers: { id: string; name: string; line: string; listed: boolean }[];
};

const priceOf = (row: { priceUnit: string; priceRappen: number }): Price => ({
  unit: priceUnitOf(row.priceUnit),
  rappen: row.priceRappen,
});

function listingView(row: PublicListingRow, viewerId: string, now: number): ListingView {
  const price = priceOf(row);
  return {
    id: row.id,
    title: row.title,
    goodFor: row.goodFor,
    line: factsLine(row.facts),
    facts: factRows(row.facts),
    reportedAt: row.reportedAt.toISOString(),
    price,
    priceWords: priceWords(price),
    maxHours: row.maxHours,
    owner: publicName({ name: row.ownerName, username: row.ownerUsername }),
    ownerHref: publicProfileHref({ username: row.ownerUsername, profilePublic: row.ownerPublic }),
    online: now - row.lastSeenAt.getTime() <= MACHINE_ONLINE_MS,
    mine: row.ownerId === viewerId,
  };
}

function askView(
  row: Awaited<ReturnType<typeof listAsks>>[number],
  viewerId: string,
  now: number,
): AskView {
  const { ask } = row;
  const side: Side = ask.ownerUserId === viewerId ? "owner" : "guest";
  const state = shownState({ ...ask, shareRevoked: row.shareRevokedAt !== null }, now);
  return {
    id: ask.id,
    side,
    title: ask.title,
    who:
      side === "owner"
        ? publicName({ name: row.guestName, username: row.guestUsername })
        : publicName({ name: row.ownerName, username: row.ownerUsername }),
    length: lengthWords(ask.hours),
    cost: ask.priceUnit === "free" ? "Free" : chf(ask.totalRappen),
    note: ask.note,
    state,
    answer: ask.answer,
    payUrl: side === "guest" && state === "accepted" ? ask.payUrl : null,
    endsAt: ask.endsAt?.toISOString() ?? null,
    useHref: side === "guest" && state === "active" ? `/compute?shared=${ask.shareId}` : null,
    acts: actsFor(side, state),
  };
}

/** Everything the marketplace tabs show one person. Closed: only their own drafts. */
export async function loadMarket(userId: string, open: boolean): Promise<MarketView> {
  const now = Date.now();
  const [standing, live, own, asks, rows] = await Promise.all([
    marketStanding(userId),
    open ? listLiveListings(userId) : [],
    listOwnListings(userId),
    listAsks(userId),
    listMachines(userId),
  ]);
  const machineOf = new Map(rows.map((m) => [m.machineId, m]));
  const listed = new Set(own.map((o) => o.listing.machineId));
  return {
    ...standing,
    listings: live.map((row) => listingView(row, userId, now)),
    mine: own.map(({ listing: l, computerName }) => {
      const price = priceOf(l);
      const blocked = l.blockedAt !== null;
      return {
        id: l.id,
        title: l.title,
        goodFor: l.goodFor,
        maxHours: l.maxHours,
        price,
        priceWords: priceWords(price),
        payUrl: l.payUrl,
        state: l.state === "live" || l.state === "paused" ? l.state : "draft",
        computer: computerName ?? "A computer that is gone",
        blocked: blocked ? (l.blockedWhy ?? "") : null,
        problem:
          listingProblem({ goodFor: l.goodFor, price, payUrl: l.payUrl, blocked }) ??
          computerProblem(machineOf.get(l.machineId) ?? null, computerSharingOpen(), now),
      };
    }),
    asks: asks.map((row) => askView(row, userId, now)),
    computers: knownMachines(rows, now)
      .filter((m) => m.channel === "local")
      .map((m) => ({
        id: m.id,
        name: m.name ?? "A computer with no name",
        line: factsLine(machineFacts(machineOf.get(m.id)?.info)),
        listed: listed.has(m.id),
      })),
  };
}

/** One listing for its own page, with what this person has going on it. */
export async function loadListing(userId: string, id: string) {
  const [row, standing, asks] = await Promise.all([
    getLiveListing(id),
    marketStanding(userId),
    listAsks(userId),
  ]);
  if (!row) return null;
  const now = Date.now();
  const mine = asks
    .filter((a) => a.ask.listingId === id && a.ask.guestUserId === userId)
    .map((a) => askView(a, userId, now));
  return {
    listing: listingView(row, userId, now),
    ask: mine.find((a) => a.acts.length > 0) ?? null,
    emailConfirmed: standing.emailConfirmed,
    agreed: standing.agreed.includes("guest"),
  };
}
