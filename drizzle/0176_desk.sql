CREATE TABLE "viewing_devices" (
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"name" text,
	"windows" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"go" jsonb,
	"push_endpoint" text,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "viewing_devices_user_id_device_id_pk" PRIMARY KEY("user_id","device_id")
);
--> statement-breakpoint
CREATE TABLE "session_desk" (
	"user_id" uuid NOT NULL,
	"channel" text NOT NULL,
	"tab" text NOT NULL,
	"name" text,
	"draft" text,
	"draft_rev" integer DEFAULT 0 NOT NULL,
	"draft_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "session_desk_user_id_channel_tab_pk" PRIMARY KEY("user_id","channel","tab")
);
--> statement-breakpoint
ALTER TABLE "viewing_devices" ADD CONSTRAINT "viewing_devices_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "session_desk" ADD CONSTRAINT "session_desk_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
