ALTER TABLE "machines" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "profile" jsonb;
