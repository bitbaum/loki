import { pgTable, uuid, text, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "./users";
import { orgs } from "./orgs";

export const agentTokens = pgTable(
  "agent_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Plaintext ck_<32 random bytes hex>. NULL once hashed (migration 0143): only
    // rows written by an old app instance mid-deploy still carry it, and the app
    // nulls it on first use. New mints never write it.
    token: text("token").unique(),
    tokenHash: text("token_hash").unique(), // sha256 hex of the full token
    tokenPrefix: text("token_prefix"), // first 8 chars, for display only
    scope: text("scope").notNull().default("legacy"), // lib/agent-token-scope.ts
    label: text("label").notNull(), // e.g. "macbook-pro" or "hetzner-vps"
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orgId: uuid("org_id").references(() => orgs.id, { onDelete: "cascade" }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    expiresAt: timestamp("expires_at", { withTimezone: true }), // null = never expires
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_agent_tokens_user_id").on(t.userId),
    index("idx_agent_tokens_token").on(t.token),
  ],
);

export type AgentToken = typeof agentTokens.$inferSelect;
export type NewAgentToken = typeof agentTokens.$inferInsert;
