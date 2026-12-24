ALTER TABLE "machine_shares" ADD COLUMN "ends_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "guests_on_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "guest_seal" jsonb;
--> statement-breakpoint
CREATE TABLE "guest_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"share_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"machine_id" text NOT NULL,
	"guest_user_id" uuid NOT NULL,
	"command" text NOT NULL,
	"repo" text,
	"ref" text,
	"state" text NOT NULL,
	"reason" text,
	"exit_code" integer,
	"output" text DEFAULT '' NOT NULL,
	"output_length" integer DEFAULT 0 NOT NULL,
	"lease" uuid,
	"lease_until" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"stop_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "guest_jobs" ADD CONSTRAINT "guest_jobs_share_id_machine_shares_id_fk" FOREIGN KEY ("share_id") REFERENCES "public"."machine_shares"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guest_jobs" ADD CONSTRAINT "guest_jobs_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "guest_jobs" ADD CONSTRAINT "guest_jobs_guest_user_id_users_id_fk" FOREIGN KEY ("guest_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_guest_jobs_owner" ON "guest_jobs" USING btree ("owner_user_id","machine_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_guest_jobs_share" ON "guest_jobs" USING btree ("share_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_guest_jobs_guest" ON "guest_jobs" USING btree ("guest_user_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_guest_jobs_running" ON "guest_jobs" USING btree ("owner_user_id","machine_id") WHERE "guest_jobs"."state" = 'running';
