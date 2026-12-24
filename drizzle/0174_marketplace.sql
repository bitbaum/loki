CREATE TABLE "compute_listings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"machine_id" text NOT NULL,
	"title" text NOT NULL,
	"good_for" text DEFAULT '' NOT NULL,
	"max_hours" integer NOT NULL,
	"price_unit" text DEFAULT 'free' NOT NULL,
	"price_rappen" integer DEFAULT 0 NOT NULL,
	"pay_url" text,
	"facts" jsonb NOT NULL,
	"reported_at" timestamp with time zone NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"blocked_at" timestamp with time zone,
	"blocked_why" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "compute_asks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"guest_user_id" uuid NOT NULL,
	"machine_id" text NOT NULL,
	"title" text NOT NULL,
	"hours" integer NOT NULL,
	"note" text,
	"price_unit" text NOT NULL,
	"price_rappen" integer NOT NULL,
	"total_rappen" integer NOT NULL,
	"pay_url" text,
	"state" text DEFAULT 'asked' NOT NULL,
	"answer" text,
	"share_id" uuid,
	"ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "marketplace_consents" (
	"user_id" uuid NOT NULL,
	"version" text NOT NULL,
	"side" text NOT NULL,
	"accepted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "marketplace_consents_user_id_version_side_pk" PRIMARY KEY("user_id","version","side")
);
--> statement-breakpoint
CREATE TABLE "marketplace_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"handled_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "cloud_offer_prices" (
	"offer" text PRIMARY KEY NOT NULL,
	"price_unit" text NOT NULL,
	"price_rappen" integer NOT NULL,
	"changed_by" uuid,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "compute_requests" ADD COLUMN "answer" text;
--> statement-breakpoint
ALTER TABLE "compute_requests" ADD COLUMN "answered_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "compute_requests" ADD COLUMN "price_words" text;
--> statement-breakpoint
ALTER TABLE "compute_listings" ADD CONSTRAINT "compute_listings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "compute_asks" ADD CONSTRAINT "compute_asks_listing_id_compute_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."compute_listings"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "compute_asks" ADD CONSTRAINT "compute_asks_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "compute_asks" ADD CONSTRAINT "compute_asks_guest_user_id_users_id_fk" FOREIGN KEY ("guest_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace_consents" ADD CONSTRAINT "marketplace_consents_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace_reports" ADD CONSTRAINT "marketplace_reports_listing_id_compute_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."compute_listings"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "marketplace_reports" ADD CONSTRAINT "marketplace_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "cloud_offer_prices" ADD CONSTRAINT "cloud_offer_prices_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_compute_listings_machine" ON "compute_listings" USING btree ("user_id","machine_id") WHERE "compute_listings"."state" <> 'deleted';
--> statement-breakpoint
CREATE INDEX "idx_compute_listings_state" ON "compute_listings" USING btree ("state","updated_at");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_compute_asks_open" ON "compute_asks" USING btree ("listing_id","guest_user_id") WHERE "compute_asks"."state" in ('asked', 'accepted', 'starting', 'active');
--> statement-breakpoint
CREATE INDEX "idx_compute_asks_owner" ON "compute_asks" USING btree ("owner_user_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_compute_asks_guest" ON "compute_asks" USING btree ("guest_user_id","created_at");
--> statement-breakpoint
CREATE INDEX "idx_compute_asks_share" ON "compute_asks" USING btree ("share_id");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_marketplace_reports_once" ON "marketplace_reports" USING btree ("listing_id","user_id");
