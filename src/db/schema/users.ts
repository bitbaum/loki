import { pgTable, uuid, text, timestamp, boolean, jsonb } from "drizzle-orm/pg-core";

export const PLAN_VALUES = ["free", "personal", "pro", "team"] as const;
/** users.build_engine — see the column. */
export const BUILD_ENGINE_CHOICES = ["own", "loki"] as const;
export type BuildEngineChoice = (typeof BUILD_ENGINE_CHOICES)[number];

export type Plan = (typeof PLAN_VALUES)[number];

export const PLAN_STATUS_VALUES = ["active", "past_due", "canceled"] as const;
export type PlanStatus = (typeof PLAN_STATUS_VALUES)[number];

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("email_verified", { withTimezone: true, mode: "date" }),
  image: text("image"),
  username: text("username").unique(),
  passwordHash: text("password_hash"),
  isDefault: boolean("is_default").default(false),
  /** Anyone may open /u/<username>. Off until the owner turns it on, on that
   *  page (redesign PRD R24; lib/profile-visibility.ts). */
  profilePublic: boolean("profile_public").default(false).notNull(),
  /** A private builder on Loki's cloud: this account's own Linux user, home
   *  and runner unit on the box (scripts/hetzner/new-tenant.sh), reconciled
   *  from this flag. Grants cloud BUILDING only — never the founder's fleet
   *  powers (execution-access.ts isFleetInfrastructureAllowed). Switched on
   *  from System → Plans. docs/architecture/private-builders.md. */
  privateBuilder: boolean("private_builder").default(false).notNull(),
  /** What this account's builds run on (config/welcome-changes.ts): "own" —
   *  the person's sign-in or a key marked for building — or "loki", Loki's
   *  key within the welcome builds and the plan's monthly builds. The person
   *  chooses in Settings → AI; the box writes the matching key into their
   *  unit (scripts/write-tenant-engines.ts); every run records which it was. */
  buildEngine: text("build_engine").$type<BuildEngineChoice>().default("own").notNull(),
  onboardedAt: timestamp("onboarded_at", { withTimezone: true }),
  // Cross-product identity bridge — the linked OrangeCat actor (= OIDC
  // id_token.sub from "Login with OrangeCat"). Null = not linked. See
  // docs/architecture/cross-product-identity-bridge.md Part A.
  orangecatActorId: uuid("orangecat_actor_id").unique(),
  // Billing
  plan: text("plan").$type<Plan>().default("free").notNull(),
  planStatus: text("plan_status").$type<PlanStatus>(),
  // OrangeCat/Bitcoin-rail passes are time-boxed (BTC has no native recurring):
  // the entitlement webhook sets this to now + period, and the
  // downgrade-expired-plans cron reverts the plan to free once it passes. Null =
  // no expiry (free tier).
  planExpiresAt: timestamp("plan_expires_at", { withTimezone: true }),
  /** The person asked to delete the account (redesign PRD 6.12). Signed out at
   *  once; signing in again within 30 days clears it; the daily retention cron
   *  deletes the account once 30 days have passed. Null = not scheduled. */
  deletionScheduledAt: timestamp("deletion_scheduled_at", { withTimezone: true }),
  // Private-zone PIN — scrypt hash in `<hash>.<salt>` format. Null = no PIN
  // configured for this user; the gate stays open. Each user sets / changes
  // / disables their own PIN through Settings → Privacy.
  privateZonePinHash: text("private_zone_pin_hash"),
  privateZonePinSetAt: timestamp("private_zone_pin_set_at", { withTimezone: true }),
  /** Personal Start my day preferences live under startMyDay. Older runner
   * restoration keys are retired and remain unread. */
  fleetSettings: jsonb("fleet_settings").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
