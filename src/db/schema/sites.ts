import { sql } from "drizzle-orm";
import {
  pgTable,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  uniqueIndex,
  check,
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { users } from "./users";
import { userProjects } from "./user-projects";
import { orchestrationRuns } from "./orchestration-runs";

/**
 * A site that is DATA — no repository, no process of its own. One shared
 * engine renders every row (docs/architecture/adr/ADR-0001-the-sites-platform.md).
 *
 * Loki is the only writer. The engine reads these three tables with a
 * SELECT-only role, so a Loki outage stops editing, never serving.
 *
 * A site is a pointer to two versions: the one being worked on
 * (`previewVersionId`) and the one the public sees (`publishedVersionId`).
 * Publish, preview and undo are each one UPDATE of one pointer; nothing is
 * rebuilt, and no version is ever changed after it is written.
 */
export const SITE_STATES = ["preview", "published", "offline", "deleted"] as const;
export type SiteState = (typeof SITE_STATES)[number];

/**
 * Which engine build serves it (ADR D8.4). Our own sites take a new build
 * first. The column exists before the second engine unit does so that turning
 * canary on is a deploy, not a migration.
 */
export const SITE_CHANNELS = ["stable", "canary"] as const;
export type SiteChannel = (typeof SITE_CHANNELS)[number];

export const sites = pgTable(
  "sites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** The <slug>.orangecat.ch label. Grammar and reserved names: lib/sites/address.ts. */
    slug: text("slug").notNull(),
    /** Who owns it: its timeline, its people, its widget key. */
    projectId: uuid("project_id")
      .notNull()
      .references(() => userProjects.id, { onDelete: "restrict" }),
    state: text("state").$type<SiteState>().notNull().default("preview"),
    channel: text("channel").$type<SiteChannel>().notNull().default("stable"),
    /** Null until the first publish. */
    // NO ACTION (the default), not RESTRICT: a version a site points at cannot
    // be deleted on its own, but deleting the site itself cascades through its
    // versions in the same statement, which RESTRICT would refuse mid-way.
    publishedVersionId: uuid("published_version_id").references((): AnyPgColumn => siteVersions.id),
    /** The draft being worked on. Null only inside the transaction that creates the site. */
    previewVersionId: uuid("preview_version_id").references((): AnyPgColumn => siteVersions.id),
    /** Previews and demos stay out of search until someone decides otherwise. */
    noindex: boolean("noindex").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_sites_slug").on(t.slug),
    index("idx_sites_project").on(t.projectId),
    check("sites_state_known", sql`${t.state} in ('preview', 'published', 'offline', 'deleted')`),
    check("sites_channel_known", sql`${t.channel} in ('stable', 'canary')`),
    // A published site must have something to publish.
    check(
      "sites_published_has_version",
      sql`${t.state} <> 'published' or ${t.publishedVersionId} is not null`,
    ),
  ],
);

/**
 * APPEND-ONLY. A version is never updated, and never deleted while a site
 * points at it (the foreign keys above refuse it). The whole history of a site
 * is `WHERE site_id = $1 ORDER BY n`, which is also what an export turns into
 * one commit per version.
 */
export const siteVersions = pgTable(
  "site_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references((): AnyPgColumn => sites.id, { onDelete: "cascade" }),
    /** 1, 2, 3 … per site. */
    n: integer("n").notNull(),
    /** A sitekit SiteSpec, validated before insert (lib/sites/version.ts). */
    spec: jsonb("spec").notNull(),
    /**
     * A sitekit SiteTheme. Null = sitekit's default look: the theme schema
     * arrives in sitekit 0.8 (ADR build step 2), and nothing may be stored that
     * nothing validated.
     */
    theme: jsonb("theme"),
    /**
     * A sitekit SiteSettings: what a page needs that is neither content nor
     * design (`lang`, an optional one-line `banner`). `{}` means sitekit's
     * defaults; validated with the theme once Loki is on sitekit 0.8.
     */
    settings: jsonb("settings").notNull().default({}),
    /** The sitekit version the spec was validated against, e.g. "0.7.0". */
    sitekitVersion: text("sitekit_version").notNull(),
    /** What changed, in words, for the history. */
    note: text("note"),
    /** The person who made it. Null when an agent run made it (then runId says which). */
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    runId: uuid("run_id").references(() => orchestrationRuns.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("uq_site_versions_site_n").on(t.siteId, t.n),
    check("site_versions_n_positive", sql`${t.n} >= 1`),
  ],
);

/** A customer's own domain for a site. Written only after DNS is checked. */
export const siteDomains = pgTable(
  "site_domains",
  {
    /** Lower-case host, no port, no trailing dot: "camille.ch", "www.camille.ch". */
    host: text("host").primaryKey(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** When DNS last pointed here. Null = not (yet) — Caddy's `ask` refuses it. */
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("idx_site_domains_site").on(t.siteId)],
);

export type Site = typeof sites.$inferSelect;
export type NewSite = typeof sites.$inferInsert;
export type SiteVersion = typeof siteVersions.$inferSelect;
export type NewSiteVersion = typeof siteVersions.$inferInsert;
export type SiteDomain = typeof siteDomains.$inferSelect;

// ---------------------------------------------------------------------------
// A build of a data site that Loki itself writes (lib/sites/build-run.ts): the
// first site a newcomer asks for, and each change asked for after. One row per
// request, with the steps it went through, so the person can watch it happen
// and the limits (config/first-site.ts) count from what is recorded.
// ---------------------------------------------------------------------------

export const SITE_BUILD_KINDS = ["first", "change"] as const;
export type SiteBuildKind = (typeof SITE_BUILD_KINDS)[number];

export const SITE_BUILD_STATUSES = ["running", "done", "failed"] as const;
export type SiteBuildStatus = (typeof SITE_BUILD_STATUSES)[number];

/** One line of a build's progress, as the watch page shows it. */
export type SiteBuildStep = {
  /** A stable key (lib/sites/build-steps.ts) so the page can mark it done. */
  key: string;
  label: string;
  state: "doing" | "done" | "skipped" | "failed";
  /** The version this step wrote, when it wrote one. */
  n?: number;
  at: string;
};

export const siteBuilds = pgTable(
  "site_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SiteBuildKind>().notNull(),
    status: text("status").$type<SiteBuildStatus>().notNull().default("running"),
    /** What the person asked for, in their words. */
    request: text("request").notNull(),
    steps: jsonb("steps").$type<SiteBuildStep[]>().notNull().default([]),
    /** Said to the person when it failed; never a stack trace. */
    error: text("error"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [
    index("idx_site_builds_site").on(t.siteId, t.createdAt),
    index("idx_site_builds_user").on(t.userId, t.createdAt),
    check("site_builds_kind_known", sql`${t.kind} in ('first', 'change')`),
    check("site_builds_status_known", sql`${t.status} in ('running', 'done', 'failed')`),
  ],
);

export type SiteBuild = typeof siteBuilds.$inferSelect;
