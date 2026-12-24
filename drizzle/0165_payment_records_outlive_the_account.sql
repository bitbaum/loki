-- A payment stays on record when its account is deleted, without its person:
-- the row is detached, never copied (lib/account/deletion.ts).
ALTER TABLE "oc_billing_grants" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "oc_billing_grants" DROP CONSTRAINT "oc_billing_grants_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "oc_billing_grants" ADD CONSTRAINT "oc_billing_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
