CREATE TABLE "site_domains" (
	"host" text PRIMARY KEY NOT NULL,
	"site_id" uuid NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site_id" uuid NOT NULL,
	"n" integer NOT NULL,
	"spec" jsonb NOT NULL,
	"theme" jsonb,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sitekit_version" text NOT NULL,
	"note" text,
	"created_by" uuid,
	"run_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_versions_n_positive" CHECK ("site_versions"."n" >= 1)
);
--> statement-breakpoint
CREATE TABLE "sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"project_id" uuid NOT NULL,
	"state" text DEFAULT 'preview' NOT NULL,
	"channel" text DEFAULT 'stable' NOT NULL,
	"published_version_id" uuid,
	"preview_version_id" uuid,
	"noindex" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sites_state_known" CHECK ("sites"."state" in ('preview', 'published', 'offline', 'deleted')),
	CONSTRAINT "sites_channel_known" CHECK ("sites"."channel" in ('stable', 'canary')),
	CONSTRAINT "sites_published_has_version" CHECK ("sites"."state" <> 'published' or "sites"."published_version_id" is not null)
);
--> statement-breakpoint
ALTER TABLE "site_domains" ADD CONSTRAINT "site_domains_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_versions" ADD CONSTRAINT "site_versions_site_id_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_versions" ADD CONSTRAINT "site_versions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_versions" ADD CONSTRAINT "site_versions_run_id_orchestration_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."orchestration_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_project_id_user_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."user_projects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_published_version_id_site_versions_id_fk" FOREIGN KEY ("published_version_id") REFERENCES "public"."site_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sites" ADD CONSTRAINT "sites_preview_version_id_site_versions_id_fk" FOREIGN KEY ("preview_version_id") REFERENCES "public"."site_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_site_domains_site" ON "site_domains" USING btree ("site_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_site_versions_site_n" ON "site_versions" USING btree ("site_id","n");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sites_slug" ON "sites" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_sites_project" ON "sites" USING btree ("project_id");--> statement-breakpoint
-- The sites engine reads these three tables and nothing else (ADR-0001 D2).
-- The role exists only on the box; anywhere else this is a no-op.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'sites_reader') THEN
    GRANT SELECT ON "sites", "site_versions", "site_domains" TO sites_reader;
  END IF;
END $$;
