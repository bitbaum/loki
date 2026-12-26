import { pgTable, uuid, text, jsonb, timestamp, index } from "drizzle-orm/pg-core";
import { users } from "./users";
import { entities } from "./entities";
import type { WidgetPlacement } from "@/config/widget-placement";

/**
 * Widget tokens — authorize the embeddable feedback widget to SUBMIT feedback
 * for one project. The token is public by design (visible in the customer
 * page's source), so the capability is write-only: a token can create
 * site_feedback rows, never read anything.
 *
 * Deliberately separate from project_shares: shares grant dossier reads and
 * revoke on a different lifecycle — coupling them would let a revoked share
 * link silently kill a customer's live widget.
 */
export const widgetTokens = pgTable(
  "widget_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => entities.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    /** Origin allowlist for submissions. NULL or empty = accept any origin
     *  (rate limiting + revocation are the spam backstops). */
    origins: jsonb("origins").$type<string[]>(),
    /** Remote kill switch: the widget's boot call renders nothing unless this is
     *  'active'. Pausing needs no customer deploy — the snippet is a pointer. */
    status: text("status").notNull().default("active"),
    /** Which side of the page the feedback tab sits on (only the side of the
     *  stored corner counts). Served by the boot call, so moving it on a customer site is
     *  a dashboard action — the alternative was editing their HTML. NULL means
     *  WIDGET_PLACEMENT_DEFAULT; see src/config/widget-placement.ts, which is
     *  the SSOT for the shape and the only thing allowed to interpret it. */
    placement: jsonb("placement").$type<WidgetPlacement>(),
    /** Heartbeat from the widget's boot call — the UI's "Live ✓" is this
     *  observed truth, never install intent. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
    lastSeenOrigin: text("last_seen_origin"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("idx_widget_tokens_project").on(t.projectId),
    index("idx_widget_tokens_user").on(t.userId),
  ],
);

export type WidgetToken = typeof widgetTokens.$inferSelect;
export type NewWidgetToken = typeof widgetTokens.$inferInsert;
