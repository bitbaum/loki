CREATE TABLE "compute_offers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"machine" text NOT NULL,
	"owner" text NOT NULL,
	"kind" text NOT NULL,
	"price" numeric,
	"state" text DEFAULT 'draft' NOT NULL,
	"consent" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"offer_id" uuid,
	"kind" text NOT NULL,
	"note" text,
	"state" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_perks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"gives" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"cost" text NOT NULL,
	"source" text DEFAULT 'manual' NOT NULL,
	"source_detail" text,
	"read_at" timestamp with time zone,
	"state" text DEFAULT 'held' NOT NULL,
	"email_opt_in" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compute_offers" ADD CONSTRAINT "compute_offers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "compute_requests" ADD CONSTRAINT "compute_requests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "compute_perks" ADD CONSTRAINT "compute_perks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_compute_offers_user_id" ON "compute_offers" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "idx_compute_requests_user_id" ON "compute_requests" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "idx_compute_perks_user_id" ON "compute_perks" USING btree ("user_id");
