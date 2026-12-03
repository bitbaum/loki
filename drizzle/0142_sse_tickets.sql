CREATE TABLE "sse_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"ticket_hash" text NOT NULL,
	"user_id" uuid NOT NULL,
	"scope" text DEFAULT 'sse' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sse_tickets" ADD CONSTRAINT "sse_tickets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_sse_tickets_ticket_hash" ON "sse_tickets" USING btree ("ticket_hash");--> statement-breakpoint
CREATE INDEX "idx_sse_tickets_user_id" ON "sse_tickets" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "idx_sse_tickets_expires_at" ON "sse_tickets" USING btree ("expires_at");--> statement-breakpoint
-- The browser no longer uses ck_ tokens for the SSE stream (it uses sse_tickets).
-- Any event-stream token minted for it before now stops being never-expiring:
-- it lapses in hours, so a copy left in a log or history dies on its own.
-- Only label = 'event-stream' rows; no other token is touched or rotated.
UPDATE "agent_tokens"
   SET "expires_at" = now() + interval '6 hours'
 WHERE "label" = 'event-stream'
   AND ("expires_at" IS NULL OR "expires_at" > now() + interval '6 hours');
