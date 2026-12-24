import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { MachineFacts } from "@/lib/compute/market";
import { users } from "./users";

/**
 * A wish to lend a machine to the team or on Orbis: a note, always a draft.
 * What is offered on the marketplace is a compute_listings row.
 */
export const computeOffers = pgTable(
  "compute_offers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    machine: text("machine").notNull(),
    owner: text("owner").notNull(),
    kind: text("kind").notNull(),
    price: numeric("price"),
    state: text("state").notNull().default("draft"),
    consent: boolean("consent").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_compute_offers_user_id").on(t.userId)],
);

/**
 * Someone asking for room on Loki Cloud (`kind` is the offer). The site owner
 * answers in Business: open, accepted or declined. Nothing here charges.
 */
export const computeRequests = pgTable(
  "compute_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    offerId: uuid("offer_id"),
    kind: text("kind").notNull(),
    note: text("note"),
    state: text("state").notNull().default("open"),
    /** The site owner's message back. */
    answer: text("answer"),
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    /** The price the person saw when they asked; null: price on request. */
    priceWords: text("price_words"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_compute_requests_user_id").on(t.userId)],
);

/**
 * One of a person's own computers, offered to others. The computer is a row of
 * `machines`, checked on the server; `facts` is what it reported about itself.
 * State is draft, live, paused or deleted. `blocked_at` is the site owner's
 * pause, which the listing's owner cannot lift.
 */
export const computeListings = pgTable(
  "compute_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    machineId: text("machine_id").notNull(),
    title: text("title").notNull(),
    goodFor: text("good_for").notNull().default(""),
    /** The longest anyone may ask for at once. */
    maxHours: integer("max_hours").notNull(),
    /** free, hour or day. */
    priceUnit: text("price_unit").notNull().default("free"),
    /** A hundredth of a franc; 0 when free. */
    priceRappen: integer("price_rappen").notNull().default(0),
    /** The owner's own OrangeCat page, where they are paid. */
    payUrl: text("pay_url"),
    facts: jsonb("facts").$type<MachineFacts>().notNull(),
    reportedAt: timestamp("reported_at", { withTimezone: true }).notNull(),
    state: text("state").notNull().default("draft"),
    blockedAt: timestamp("blocked_at", { withTimezone: true }),
    blockedWhy: text("blocked_why"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_compute_listings_machine")
      .on(t.userId, t.machineId)
      .where(sql`${t.state} <> 'deleted'`),
    index("idx_compute_listings_state").on(t.state, t.updatedAt),
  ],
);

/**
 * One person asking to use one listed computer. The price, the way to pay and
 * the title are copied when they ask, so a later edit changes nothing agreed.
 * States and moves: lib/compute/market.
 */
export const computeAsks = pgTable(
  "compute_asks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => computeListings.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    guestUserId: uuid("guest_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    machineId: text("machine_id").notNull(),
    title: text("title").notNull(),
    hours: integer("hours").notNull(),
    note: text("note"),
    priceUnit: text("price_unit").notNull(),
    priceRappen: integer("price_rappen").notNull(),
    totalRappen: integer("total_rappen").notNull(),
    payUrl: text("pay_url"),
    state: text("state").notNull().default("asked"),
    /** What the owner wrote when they said no. */
    answer: text("answer"),
    /** The machine_shares row that is the access. */
    shareId: uuid("share_id"),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_compute_asks_open")
      .on(t.listingId, t.guestUserId)
      .where(sql`${t.state} in ('asked', 'accepted', 'starting', 'active')`),
    index("idx_compute_asks_owner").on(t.ownerUserId, t.createdAt),
    index("idx_compute_asks_guest").on(t.guestUserId, t.createdAt),
    index("idx_compute_asks_share").on(t.shareId),
  ],
);

/** Who agreed to which version of the marketplace rules, as which side, and when. */
export const marketplaceConsents = pgTable(
  "marketplace_consents",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: text("version").notNull(),
    /** owner or guest. */
    side: text("side").notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.version, t.side] })],
);

/** A person told the site owner that something is wrong with a listing. */
export const marketplaceReports = pgTable(
  "marketplace_reports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listingId: uuid("listing_id")
      .notNull()
      .references(() => computeListings.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    reason: text("reason").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    handledAt: timestamp("handled_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("uq_marketplace_reports_once").on(t.listingId, t.userId)],
);

/** What the site owner charges for a Loki Cloud offer. No row: price on request. */
export const cloudOfferPrices = pgTable("cloud_offer_prices", {
  offer: text("offer").primaryKey(),
  /** hour, day or month. */
  priceUnit: text("price_unit").notNull(),
  priceRappen: integer("price_rappen").notNull(),
  changedBy: uuid("changed_by").references(() => users.id, { onDelete: "set null" }),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Subscription perks and offers as capacity (R95): what it gives, when it
 * expires, what it costs. Source is manual or email. One account never
 * sees another's rows.
 */
export const computePerks = pgTable(
  "compute_perks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    gives: text("gives").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    cost: text("cost").notNull(),
    source: text("source").notNull().default("manual"),
    sourceDetail: text("source_detail"),
    readAt: timestamp("read_at", { withTimezone: true }),
    state: text("state").notNull().default("held"),
    emailOptIn: boolean("email_opt_in").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_compute_perks_user_id").on(t.userId)],
);

export type ComputeOfferRow = typeof computeOffers.$inferSelect;
export type ComputeRequestRow = typeof computeRequests.$inferSelect;
export type ComputePerkRow = typeof computePerks.$inferSelect;
