CREATE TABLE "own_servers" (
	"user_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"server_id" text NOT NULL,
	"name" text,
	"note" text,
	"company" text,
	"place" text,
	"cores" integer,
	"memory_gb" real,
	"disk_gb" integer,
	"graphics" text,
	"price_cents" integer,
	"currency" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "own_servers_user_id_provider_server_id_pk" PRIMARY KEY("user_id","provider","server_id")
);
--> statement-breakpoint
ALTER TABLE "own_servers" ADD CONSTRAINT "own_servers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
