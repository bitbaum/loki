ALTER TABLE "machines" ADD COLUMN "allow_view_away" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "allow_control_away" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "away_ask" text;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "away_ask_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "machine_pairings" ADD COLUMN "wants_host_key" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "machine_pairings" ADD COLUMN "replace_machine_id" text;
