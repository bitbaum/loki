import { pgTable, uuid, text, timestamp, index, uniqueIndex } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * A short-lived credential for the SSE bridge only (lib/sse-ticket.ts).
 * Only the SHA-256 of the ticket is kept. Not an agent token: nothing but the
 * bridge reads this table.
 */
export const sseTickets = pgTable(
  "sse_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketHash: text("ticket_hash").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scope: text("scope").notNull().default("sse"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_sse_tickets_ticket_hash").on(t.ticketHash),
    index("idx_sse_tickets_user_id").on(t.userId),
    index("idx_sse_tickets_expires_at").on(t.expiresAt),
  ],
);

export type SseTicket = typeof sseTickets.$inferSelect;
