ALTER TABLE "users" ADD COLUMN "profile_public" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "users" SET "profile_public" = true WHERE "is_default" = true OR "id" IN (SELECT "user_id" FROM "user_projects" WHERE "listed_publicly" = true);
