-- Invite-only account creation (lib/auth/signup-invites.ts, DLE-24).
-- Tokens are kept as SHA-256 only; every pending legacy invitation (made by
-- any account, raw token at rest, often with no address) is revoked: the
-- operator re-invites by address. An invite may be rebound ONCE to a
-- provider-verified address (invited_email keeps the original; S7).
ALTER TABLE "invitations" DROP CONSTRAINT "invitations_used_by_users_id_fk";
--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "invited_email" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "rebound_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "pending_email" text;--> statement-breakpoint
ALTER TABLE "invitations" ADD COLUMN "pending_email_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_used_by_users_id_fk" FOREIGN KEY ("used_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_invitations_email" ON "invitations" USING btree ("email");--> statement-breakpoint
UPDATE "invitations" SET "token_hash" = encode(sha256(convert_to("token", 'UTF8')), 'hex');--> statement-breakpoint
UPDATE "invitations" SET "revoked_at" = now() WHERE "used_at" IS NULL AND "revoked_at" IS NULL;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash");--> statement-breakpoint
ALTER TABLE "invitations" DROP CONSTRAINT "invitations_token_unique";--> statement-breakpoint
DROP INDEX "idx_invitations_token";--> statement-breakpoint
ALTER TABLE "invitations" ALTER COLUMN "token_hash" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "invitations" DROP COLUMN "token";
