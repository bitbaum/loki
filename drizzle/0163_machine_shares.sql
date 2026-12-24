CREATE TABLE "machine_shares" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"machine_id" text NOT NULL,
	"email" text,
	"mode" text DEFAULT 'ask' NOT NULL,
	"token_hash" text NOT NULL,
	"guest_user_id" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machine_shares_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "machine_shares" ADD CONSTRAINT "machine_shares_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "machine_shares" ADD CONSTRAINT "machine_shares_guest_user_id_users_id_fk" FOREIGN KEY ("guest_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_machine_shares_owner" ON "machine_shares" USING btree ("owner_user_id","machine_id");
--> statement-breakpoint
CREATE INDEX "idx_machine_shares_guest" ON "machine_shares" USING btree ("guest_user_id");
