CREATE TABLE "loki_key_reservations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"run_id" uuid,
	"engine" text NOT NULL,
	"reserved_usd" double precision NOT NULL,
	"month" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "loki_key_reservations" ADD CONSTRAINT "loki_key_reservations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loki_key_reservations" ADD CONSTRAINT "loki_key_reservations_run_id_orchestration_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."orchestration_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_loki_key_reservations_month" ON "loki_key_reservations" USING btree ("month");--> statement-breakpoint
CREATE INDEX "idx_loki_key_reservations_run" ON "loki_key_reservations" USING btree ("run_id");