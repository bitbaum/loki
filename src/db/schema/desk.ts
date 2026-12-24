import { integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import type { DeskGo, DeskWindow } from "@/lib/desk/rules";
import { users } from "./users";

/**
 * The devices a person looks at Loki on (R25, R27): each browser, home-screen
 * app and Loki Desktop, with what every open window of it shows. Not the
 * machines sessions run on; those are `machines`.
 */
export const viewingDevices = pgTable(
  "viewing_devices",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** Made by the browser once and kept there. A label, never a permission. */
    deviceId: uuid("device_id").notNull(),
    kind: text("kind").notNull(),
    /** What the device calls itself ("Firefox on Linux"). */
    label: text("label").notNull(),
    /** The name the person gave it. */
    name: text("name"),
    windows: jsonb("windows").$type<Record<string, DeskWindow>>().notNull().default({}),
    /** A session sent here from another device, until this one takes it. */
    go: jsonb("go").$type<DeskGo>(),
    /** This browser's own push address, to reach it when it is closed. */
    pushEndpoint: text("push_endpoint"),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.deviceId] })],
);

/**
 * What a person keeps about a session, for every device: the name they gave
 * it and the words they have typed and not sent.
 */
export const sessionDesk = pgTable(
  "session_desk",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    channel: text("channel").$type<"cloud" | "local">().notNull(),
    tab: text("tab").notNull(),
    name: text("name"),
    draft: text("draft"),
    /** Counts the changes to the draft, so two clocks are never compared. */
    draftRev: integer("draft_rev").notNull().default(0),
    /** The window that wrote it last. */
    draftBy: uuid("draft_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.channel, t.tab] })],
);

export type ViewingDeviceRow = typeof viewingDevices.$inferSelect;
