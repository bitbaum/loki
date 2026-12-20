ALTER TABLE "user_model_keys" ADD COLUMN "orangecat_monthly_call_limit" integer;--> statement-breakpoint
ALTER TABLE "user_model_keys" ADD COLUMN "orangecat_call_month" text;--> statement-breakpoint
ALTER TABLE "user_model_keys" ADD COLUMN "orangecat_calls" integer DEFAULT 0 NOT NULL;