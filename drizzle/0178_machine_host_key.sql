ALTER TABLE "machines" ADD COLUMN "host_key_hash" text;--> statement-breakpoint
ALTER TABLE "machines" ADD COLUMN "host_token_id" uuid;
