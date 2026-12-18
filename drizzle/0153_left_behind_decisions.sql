CREATE TABLE "left_behind_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"repo_path" text NOT NULL,
	"kind" text NOT NULL,
	"ref" text NOT NULL,
	"mark" text NOT NULL,
	"decision" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "left_behind_decisions" ADD CONSTRAINT "left_behind_decisions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "left_behind_decisions_one" ON "left_behind_decisions" USING btree ("user_id","repo_path","kind","ref","mark");--> statement-breakpoint
CREATE INDEX "left_behind_decisions_lookup" ON "left_behind_decisions" USING btree ("user_id","repo_path");