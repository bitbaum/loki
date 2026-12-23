import { boolean, index, numeric, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * A machine or GPU someone is willing to offer (PRD 7.5). Price stays null
 * until the owner sets one. State is draft, live or paused. Live listings
 * wait for payments, identity checks and terms.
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

/** Someone asking for capacity. Choose writes one of these; it never charges. */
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
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_compute_requests_user_id").on(t.userId)],
);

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
