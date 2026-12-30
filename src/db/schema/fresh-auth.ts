import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { users } from "./users";

/**
 * When this session last proved the person is here: a sign-in, or a password
 * check on the same session. The client never writes this.
 */
export const freshAuth = pgTable("fresh_auth", {
  sessionKey: text("session_key").primaryKey(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  authenticatedAt: timestamp("authenticated_at", { withTimezone: true }).notNull(),
});
