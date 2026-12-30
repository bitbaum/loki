import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import type { MachineInfo } from "@/lib/machine-info";
import type { MachineProfile } from "@/lib/machines/profile";
import type { SealReport } from "@/lib/guest-work/contract";
import { boolean, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * One row per machine on an account (PRD compute-continuity R914,
 * src/lib/machines/identity.ts). Written beside `runtime_snapshots` on every
 * heartbeat and read by the Machines page; presence and dispatch still read
 * `runtime_snapshots`, so this table cannot take a builder offline.
 */
export const machines = pgTable(
  "machines",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Minted by the runner, or `legacy:<channel>` for a runner that sends none. */
    machineId: text("machine_id").notNull(),
    channel: text("channel").notNull(),
    /** The name the machine gives itself (its host name), from each heartbeat. */
    name: text("name"),
    /** The name and note the person gave it; no heartbeat ever writes them. */
    displayName: text("display_name"),
    note: text("note"),
    /** What it is made of; kept when a later heartbeat does not say. */
    profile: jsonb("profile").$type<MachineProfile>(),
    runnerVersion: text("runner_version"),
    /** The machine's own readings at its last heartbeat. */
    info: jsonb("info").$type<MachineInfo>(),
    /** Its AI tools as it last checked them; null when it sent no list. */
    aiTools: jsonb("ai_tools").$type<ProviderInventoryEntry[]>(),
    /** Guests may run work here since then, or since the owner last asked for a
     *  new check of the seal. Null: no guest work, whoever was invited. */
    guestsOnAt: timestamp("guests_on_at", { withTimezone: true }),
    /** What the computer found when it tested its own seal (lib/guest-work). */
    guestSeal: jsonb("guest_seal").$type<SealReport>(),
    /** Hash of the per-machine key issued once, when its person said yes. */
    hostKeyHash: text("host_key_hash"),
    /** The agent token issued with that key. Another token cannot claim it. */
    hostTokenId: uuid("host_token_id"),
    /** On only after a fresh web sign-in and a yes on this computer. */
    allowViewAway: boolean("allow_view_away").notNull().default(false),
    /** On only after its own local yes and a fresh web sign-in. */
    allowControlAway: boolean("allow_control_away").notNull().default(false),
    /** Pending enable: "view" or "control", until the computer answers. */
    awayAsk: text("away_ask"),
    awayAskNonce: text("away_ask_nonce"),
    awayAskExpiresAt: timestamp("away_ask_expires_at", { withTimezone: true }),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.machineId] })],
);

export type MachineRow = typeof machines.$inferSelect;
