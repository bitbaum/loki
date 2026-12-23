ALTER TABLE "prd_item_revisions" ADD COLUMN "kind" text DEFAULT 'reword' NOT NULL;--> statement-breakpoint
ALTER TABLE "prd_item_revisions" ADD COLUMN "place" jsonb;