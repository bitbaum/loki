-- What a pass still owes its holder in AI time (src/lib/billing/grant-pass.ts).
-- Additive: a pass from before this has asked for none, so none is given twice.
ALTER TABLE "oc_billing_grants" ADD COLUMN "engine_wanted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "oc_billing_grants" ADD COLUMN "engine_periods_given" integer DEFAULT 0 NOT NULL;
