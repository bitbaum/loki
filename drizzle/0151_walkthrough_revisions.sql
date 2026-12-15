CREATE TABLE "walkthrough_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"repo_path" text NOT NULL,
	"slug" text NOT NULL,
	"path_id" text NOT NULL,
	"comment" text NOT NULL,
	"path" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "walkthrough_revisions" ADD CONSTRAINT "walkthrough_revisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "walkthrough_revisions_lookup" ON "walkthrough_revisions" USING btree ("user_id","repo_path","slug","created_at");