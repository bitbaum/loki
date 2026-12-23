CREATE TABLE "work_commits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid,
	"project_key" text NOT NULL,
	"sha" text NOT NULL,
	"subject" text NOT NULL,
	"folder" text NOT NULL,
	"branch" text,
	"items" jsonb NOT NULL,
	"prompt_id" uuid,
	"prompt_by" text,
	"committed_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "source_key" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "ref" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "sender" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "how" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "session_id" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "machine" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "folder" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "branch" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "model" text;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "items" jsonb;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "items_edited" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "output_tokens" integer;--> statement-breakpoint
ALTER TABLE "prompt_history" ADD COLUMN "last_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "work_commits" ADD CONSTRAINT "work_commits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_commits" ADD CONSTRAINT "work_commits_project_id_entities_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."entities"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_commits" ADD CONSTRAINT "work_commits_prompt_id_prompt_history_id_fk" FOREIGN KEY ("prompt_id") REFERENCES "public"."prompt_history"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_commits_sha" ON "work_commits" USING btree ("user_id","sha");--> statement-breakpoint
CREATE INDEX "idx_work_commits_project" ON "work_commits" USING btree ("user_id","project_id","committed_at");--> statement-breakpoint
CREATE INDEX "idx_work_commits_prompt" ON "work_commits" USING btree ("prompt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "prompt_history_source" ON "prompt_history" USING btree ("user_id","source_key");--> statement-breakpoint
CREATE INDEX "idx_prompt_history_session" ON "prompt_history" USING btree ("user_id","session_id","dispatched_at");