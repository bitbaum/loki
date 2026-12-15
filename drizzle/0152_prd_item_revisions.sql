CREATE TABLE "prd_item_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"repo_path" text NOT NULL,
	"slug" text NOT NULL,
	"item_id" text NOT NULL,
	"comment" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prd_item_revisions" ADD CONSTRAINT "prd_item_revisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "prd_item_revisions_lookup" ON "prd_item_revisions" USING btree ("user_id","repo_path","slug","created_at");