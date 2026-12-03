-- agent_tokens: hashed storage, a scope, and room for an expiry on every mint.
-- Forward-compatible and idempotent. Nothing is revoked, re-minted or expired:
-- every existing row keeps its full access as scope 'legacy' and its expires_at.
--
-- 1. new columns; the plaintext column becomes nullable
ALTER TABLE "agent_tokens" ADD COLUMN IF NOT EXISTS "token_hash" text;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD COLUMN IF NOT EXISTS "token_prefix" text;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD COLUMN IF NOT EXISTS "scope" text DEFAULT 'legacy' NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_tokens" ALTER COLUMN "token" DROP NOT NULL;--> statement-breakpoint
-- 2. backfill the hash and display prefix from the plaintext
UPDATE "agent_tokens"
   SET "token_hash" = encode(sha256("token"::bytea), 'hex'),
       "token_prefix" = left("token", 8)
 WHERE "token" IS NOT NULL AND "token_hash" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "agent_tokens_token_hash_unique" ON "agent_tokens" USING btree ("token_hash");--> statement-breakpoint
-- 3. plaintext gone from the live database (new dumps no longer hold tokens).
-- Only rows that now have a hash; a row an old app instance writes mid-deploy
-- keeps its plaintext until the app backfills it on first use.
UPDATE "agent_tokens" SET "token" = NULL WHERE "token_hash" IS NOT NULL AND "token" IS NOT NULL;
