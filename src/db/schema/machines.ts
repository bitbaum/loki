import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import type { MachineInfo } from "@/lib/machine-info";
import { jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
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
    name: text("name"),
    runnerVersion: text("runner_version"),
    /** The machine's own readings at its last heartbeat. */
    info: jsonb("info").$type<MachineInfo>(),
    /** Its AI tools as it last checked them; null when it sent no list. */
    aiTools: jsonb("ai_tools").$type<ProviderInventoryEntry[]>(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.machineId] })],
);

export type MachineRow = typeof machines.$inferSelect;
