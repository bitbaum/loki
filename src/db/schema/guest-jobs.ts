import { sql } from "drizzle-orm";
import { index, integer, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { machineShares } from "./machine-shares";
import { users } from "./users";

/**
 * One command a guest runs on a computer shared with them (lib/guest-work).
 * Apart from pending_commands on purpose: those are claimed only by the account
 * that queued them, and a guest's work is claimed by the owner's computer.
 */
export const guestJobs = pgTable(
  "guest_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    shareId: uuid("share_id")
      .notNull()
      .references(() => machineShares.id, { onDelete: "cascade" }),
    ownerUserId: uuid("owner_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    machineId: text("machine_id").notNull(),
    guestUserId: uuid("guest_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    command: text("command").notNull(),
    /** https address of a public repository; null: a command by itself. */
    repo: text("repo"),
    ref: text("ref"),
    state: text("state").notNull(),
    reason: text("reason"),
    exitCode: integer("exit_code"),
    output: text("output").notNull().default(""),
    outputLength: integer("output_length").notNull().default(0),
    /** Known to the computer that took the job, and to nobody else. */
    lease: uuid("lease"),
    leaseUntil: timestamp("lease_until", { withTimezone: true }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    /** owner or guest: who pressed Stop while it ran. */
    stopBy: text("stop_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_guest_jobs_owner").on(t.ownerUserId, t.machineId, t.createdAt),
    index("idx_guest_jobs_share").on(t.shareId, t.createdAt),
    index("idx_guest_jobs_guest").on(t.guestUserId),
    // One guest job at a time on one computer, whatever two askers do at once.
    uniqueIndex("uq_guest_jobs_running")
      .on(t.ownerUserId, t.machineId)
      .where(sql`${t.state} = 'running'`),
  ],
);

export type GuestJobRow = typeof guestJobs.$inferSelect;
