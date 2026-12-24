-- A payment stays on record when its account is deleted, without its person:
-- the row is detached, never copied (lib/account/deletion.ts).
ALTER TABLE "oc_billing_grants" ALTER COLUMN "user_id" DROP NOT NULL;--> statement-breakpoint
-- The old rule is found by what it does, not by its name: production's table was
-- made before drizzle named it, and dropping it by the drizzle name stopped the
-- deploy of 24 December 2026.
DO $$
DECLARE old_rule record;
BEGIN
  FOR old_rule IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'oc_billing_grants'::regclass
      AND c.contype = 'f'
      AND a.attname = 'user_id'
  LOOP
    EXECUTE format('ALTER TABLE oc_billing_grants DROP CONSTRAINT %I', old_rule.conname);
  END LOOP;
END $$;--> statement-breakpoint
-- NOT VALID: it holds for every change from now on, and an old row whose
-- account is already gone does not stop the deploy.
ALTER TABLE "oc_billing_grants" ADD CONSTRAINT "oc_billing_grants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action NOT VALID;
