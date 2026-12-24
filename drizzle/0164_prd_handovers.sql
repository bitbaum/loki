CREATE TABLE "prd_handovers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"version" text,
	"version_when" text,
	"tool" jsonb,
	"attempts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"told" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"now_text" text,
	"looked_at" timestamp with time zone,
	"withdrawn_at" timestamp with time zone,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prd_handovers" ADD CONSTRAINT "prd_handovers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "prd_handovers_open" ON "prd_handovers" USING btree ("user_id","project_id","slug") WHERE "prd_handovers"."withdrawn_at" is null and "prd_handovers"."done_at" is null;
--> statement-breakpoint
CREATE TABLE "prd_suggestion_answers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"repo_path" text NOT NULL,
	"slug" text NOT NULL,
	"key" text NOT NULL,
	"answer" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "prd_suggestion_answers" ADD CONSTRAINT "prd_suggestion_answers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "prd_suggestion_answers_one" ON "prd_suggestion_answers" USING btree ("user_id","repo_path","slug","key");
