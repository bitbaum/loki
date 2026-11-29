-- Pictures move to the R2 bucket (docs/infrastructure/media-storage.md).
-- Additive only: the bytes stay readable where they are until the drain
-- (src/lib/media/drain.ts) has verified each one in the bucket and nulled it.
-- Dropping conversation_images.data and site_feedback.screenshots is a manual
-- step once both are empty: apply-schema.sh refuses DROP COLUMN, on purpose.
ALTER TABLE "conversation_images" ALTER COLUMN "data" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "conversation_images" ADD COLUMN "object_key" text;--> statement-breakpoint
ALTER TABLE "site_feedback" ADD COLUMN "screenshot_keys" jsonb;
