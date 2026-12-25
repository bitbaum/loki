#!/usr/bin/env bash
#
# Tests for which SCHEMA an app's migrations land in.
#
# This is the question that broke botsmann. One supabase database backs several
# apps: orangecat owns `public` and its 128 tables, printcraft has its own
# schema, botsmann had none. The manifest's db field said '-', which deploy.sh
# reads as "no database" and skips the schema step entirely — so eleven
# migrations sat unapplied for months while every deploy went green and
# /api/health returned 503 from a table that did not exist.
#
# The fix has two halves and both are pinned here:
#
#   1. `-` must keep meaning "skip" for the apps that genuinely have no DB, so
#      the fix cannot start provisioning schemas for camille or substrata.
#   2. A supabase app declares `supabase:<schema>` and its migrations must land
#      THERE, never in public — because landing in public is not merely untidy.
#      botsmann's 001 defines `CREATE OR REPLACE FUNCTION update_updated_at()`,
#      a name public already holds, so the apply would have silently redefined
#      the function orangecat's triggers call. A test that only checked table
#      names would have missed that.
#
# Pure: no box, no database, no checkout.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/apply-schema.sh"
MANIFEST="$HERE/apps.conf"

PASS=0; FAIL=0
ok() { printf '  ✓ %s\n' "$1"; PASS=$((PASS + 1)); }
no() { printf '  ✗ %s\n' "$1"; FAIL=$((FAIL + 1)); }

export APPLY_SCHEMA_LIB_ONLY=1
# shellcheck source=/dev/null
source "$SCRIPT" testapp /nonexistent - .
unset APPLY_SCHEMA_LIB_ONLY

# eq <expected> <actual> <label>
eq() { [ "$1" = "$2" ] && ok "$3" || no "$3 (want '$1', got '$2')"; }

# rejects <db> <label> — schema_from_db must fail, not silently pick a schema
rejects() {
  local out
  if out=$(schema_from_db "$1" 2>/dev/null); then
    no "$2 — accepted it and returned '$out'"
  else
    ok "$2"
  fi
}

echo "schema_from_db — which schema does this app own?"
eq public   "$(schema_from_db -)"                  "'-' stays public (and deploy.sh skips it entirely)"
eq public   "$(schema_from_db kivvi)"              "a host database name is unchanged"
eq public   "$(schema_from_db aoz_wohnen)"         "underscores in a host db name are not a schema"
eq botsmann "$(schema_from_db supabase:botsmann)"  "supabase:botsmann -> botsmann"
eq acme_co  "$(schema_from_db supabase:acme_co)"   "underscores are allowed in a schema name"

echo
echo "schema_from_db — refuses rather than guesses"
rejects "supabase:"            "'supabase:' with no schema name"
rejects "supabase:public"      "'supabase:public' would put a second app in orangecat's schema"
rejects "supabase:pg_temp"     "a pg_-prefixed schema is reserved by Postgres"
rejects "supabase:Botsmann"    "uppercase would need quoting everywhere it is interpolated"
rejects "supabase:bots;drop"   "a semicolon is interpolated straight into SQL"
rejects "supabase:a b"         "a space is interpolated straight into SQL"

echo
echo "ledger_for — each app's ledger sits beside its own tables"
eq "public._deploy_schema_history"   "$(ledger_for public)"   "public keeps the ledger it already has"
eq "botsmann._deploy_schema_history" "$(ledger_for botsmann)" "botsmann gets its own"
[ "$(ledger_for botsmann)" != "$(ledger_for public)" ] \
  && ok "two apps never share one ledger (shared tags make 'up to date' meaningless)" \
  || no "two apps share a ledger"

echo
echo "the script itself"
grep -q 'SET LOCAL search_path TO \$TARGET_SCHEMA' "$SCRIPT" \
  && ok "the batch sets search_path — this is what keeps CREATE TABLE out of public" \
  || no "the batch never sets search_path, so unqualified DDL lands in public"
grep -q 'ALTER DEFAULT PRIVILEGES IN SCHEMA \$TARGET_SCHEMA' "$SCRIPT" \
  && ok "default privileges are granted before the tables exist" \
  || no "only existing tables are granted, so migrations create unreachable tables"
grep -q "table_schema='\$TARGET_SCHEMA'" "$SCRIPT" \
  && ok "the baseline guard counts the app's OWN tables" \
  || no "the baseline guard counts public, where another app's 128 tables hide an empty schema"
! grep -qE "INSERT INTO public\._deploy_schema_history|FROM public\._deploy_schema_history" "$SCRIPT" \
  && ok "no ledger reference is hardcoded to public" \
  || no "a hardcoded public ledger reference survives"

echo
echo "the public role — no table PostgREST serves may be readable without RLS (botsmann.consultations, 2026-10-06)"
sql=$(public_exposure_sql botsmann)
case "$sql" in
  *"nspname = 'botsmann'"*"NOT c.relrowsecurity"*"has_table_privilege('anon', c.oid, 'SELECT')"*) ok "public_exposure_sql asks for anon-readable tables with RLS off, in the app's schema" ;;
  *) no "public_exposure_sql builds the wrong query: $sql" ;;
esac
public_exposure_sql "x; DROP TABLE y" >/dev/null 2>&1 && no "public_exposure_sql quoted a non-identifier" || ok "public_exposure_sql refuses a non-identifier schema"
[ "$(grep -c 'refuse_public_exposure || exit 1' "$SCRIPT")" -ge 2 ] \
  && ok "the exposure guard runs on BOTH supabase exits (applied, and already up to date)" \
  || no "the exposure guard is not on both supabase exits"
! grep -qE 'GRANT ALL ON TABLES TO anon' "$SCRIPT" \
  && ok "new tables are never default-granted to anon" \
  || no "the script still default-grants ALL on tables to anon"
grep -q 'GRANT ALL ON TABLES TO service_role' "$SCRIPT" \
  && ok "new tables default to service_role" \
  || no "service_role lost its default table access"

echo
echo "the destructive guard — a statement, not a substring"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

# blocks <label> <sql...> — the guard must find something
blocks() {
  local label="$1"; shift
  printf '%b' "$*" > "$TMP/m.sql"
  if destructive_hits "$TMP/m.sql" >/dev/null; then ok "$label"; else no "$label"; fi
}
# allows <label> <sql...> — the guard must find nothing
allows() {
  local label="$1"; shift
  printf '%b' "$*" > "$TMP/m.sql"
  if destructive_hits "$TMP/m.sql" >/dev/null; then no "$label"; else ok "$label"; fi
}

blocks "a bare DROP TABLE still blocks the deploy" \
  'CREATE TABLE a(id int);\nDROP TABLE legacy_users;\n'
blocks "a DROP COLUMN still blocks" \
  'ALTER TABLE a DROP COLUMN b;\n'
blocks "a real DELETE FROM at statement level still blocks" \
  'DELETE FROM users WHERE id = 1;\n'

allows "DELETE FROM inside a function body does NOT block (this aborted botsmann's deploy)" \
  'CREATE OR REPLACE FUNCTION cleanup_rate_limits() RETURNS INTEGER AS $$\nBEGIN\n  DELETE FROM rate_limits WHERE window_start < now();\n  RETURN 1;\nEND;\n$$ LANGUAGE plpgsql;\n'
allows "a tagged dollar-quote is handled too" \
  'CREATE FUNCTION f() RETURNS void AS $body$\nBEGIN\n  TRUNCATE t;\nEND;\n$body$ LANGUAGE plpgsql;\n'
blocks "the guard resumes after the body closes" \
  'CREATE FUNCTION f() RETURNS void AS $$\nBEGIN\n  DELETE FROM inner_only;\nEND;\n$$ LANGUAGE plpgsql;\nDROP TABLE after_body;\n'
allows "a comment that names DROP COLUMN is not a statement (held loki's 0140 from 2026-11-26)" \
  '-- Dropping a.data is a manual step: apply-schema.sh refuses DROP COLUMN, on purpose.\nALTER TABLE "a" ALTER COLUMN "data" DROP NOT NULL;--> statement-breakpoint\nALTER TABLE "a" ADD COLUMN "k" text;\n'
blocks "a statement before a trailing comment still blocks" \
  'ALTER TABLE a DROP COLUMN b; -- cleanup\n'
allows "additive DDL is never destructive" \
  'CREATE TABLE IF NOT EXISTS a(id uuid PRIMARY KEY);\nCREATE INDEX i ON a(id);\n'

# Refused: the forms that really lose or rewrite data.
blocks "DROP SCHEMA blocks" 'DROP SCHEMA old CASCADE;\n'
blocks "TRUNCATE t blocks" 'TRUNCATE t;\n'
blocks "TRUNCATE TABLE t blocks" 'TRUNCATE TABLE t;\n'
blocks "TRUNCATE ONLY t blocks" 'truncate only t;\n'
blocks "an ALTER COLUMN TYPE rewrite blocks" 'ALTER TABLE a ALTER COLUMN b TYPE bigint;\n'

# A trigger's event list names statements; it runs none (causius, 2026-12-25).
allows "causius line 41: BEFORE UPDATE OR DELETE OR TRUNCATE ON" \
  'CREATE TRIGGER room_audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON room_audit\nFOR EACH STATEMENT EXECUTE FUNCTION f();\n'
allows "AFTER INSERT OR UPDATE ON" 'CREATE TRIGGER t AFTER INSERT OR UPDATE ON x FOR EACH ROW EXECUTE FUNCTION f();\n'
allows "INSTEAD OF DELETE ON" 'CREATE TRIGGER t INSTEAD OF DELETE ON v FOR EACH ROW EXECUTE FUNCTION f();\n'
allows "a constraint trigger with UPDATE OF columns" \
  'CREATE CONSTRAINT TRIGGER "t" AFTER UPDATE OF "a", b OR TRUNCATE ON x EXECUTE FUNCTION f();\n'
allows "an event list and its ON wrapped over lines, in lower case" \
  'create or replace trigger t\n  before update or\n  -- and\n  truncate\n  on x execute function f();\n'
allows "FK ON DELETE cascade / ON UPDATE no action" \
  'ALTER TABLE "a" ADD CONSTRAINT "k" FOREIGN KEY ("m") REFERENCES "public"."matters"("id") ON DELETE cascade ON UPDATE no action;\n'
allows "FK ON DELETE set null / set default / restrict" \
  'CREATE TABLE a(m int REFERENCES m(id) ON DELETE set null, n int REFERENCES n(id) ON DELETE SET DEFAULT ON UPDATE RESTRICT);\n'

TRG='CREATE TRIGGER t BEFORE DELETE OR TRUNCATE ON x EXECUTE FUNCTION f();'
blocks "a TRUNCATE later in a file with a trigger blocks" "$TRG\nTRUNCATE t;\n"
blocks "a DELETE FROM later in a file with a trigger blocks" "$TRG\nDELETE FROM t;\n"
blocks "a TRUNCATE on the trigger's own line blocks" "$TRG TRUNCATE t;\n"
blocks "a DELETE FROM on the trigger's own line blocks" "$TRG DELETE FROM t;\n"
blocks "a TRUNCATE before a trigger on one line blocks" "TRUNCATE t; $TRG\n"
blocks "an unfinished event list hides nothing" 'CREATE TRIGGER t BEFORE DELETE OR\nTRUNCATE t;\n'
blocks "DROP TRIGGER is judged as before" 'DROP TRIGGER t ON x; TRUNCATE x;\n'
printf '%b' "$TRG\nTRUNCATE t;\n" > "$TMP/m.sql"
eq "2:TRUNCATE t;" "$(destructive_hits "$TMP/m.sql")" "the refusal names only the real line, as written"
grep -q 'hits=$(destructive_hits "$f")' "$SCRIPT" \
  && ok "the deploy decides with the function these cases call" \
  || no "the deploy no longer calls destructive_hits"

# causius drizzle/0005_case_space.sql, the migration that was refused.
cat > "$TMP/m.sql" <<'SQL'
CREATE TABLE "room_audit" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"matter_id" uuid NOT NULL,
	"invite_id" uuid NOT NULL,
	"actor" text NOT NULL,
	"action" text NOT NULL,
	"detail" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "room_invites" (
	"id" uuid PRIMARY KEY NOT NULL,
	"matter_id" uuid NOT NULL,
	"invitee" text,
	"invitee_email" text,
	"helper_id" uuid,
	"engagement_id" uuid,
	"role" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD COLUMN "dedupe_key" text;--> statement-breakpoint
ALTER TABLE "matters" ADD COLUMN "room_shared" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "participants" ADD COLUMN "sealed_member_key" text;--> statement-breakpoint
ALTER TABLE "room_invites" ADD CONSTRAINT "room_invites_matter_id_matters_id_fk" FOREIGN KEY ("matter_id") REFERENCES "public"."matters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_invites" ADD CONSTRAINT "room_invites_invitee_users_id_fk" FOREIGN KEY ("invitee") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_invites" ADD CONSTRAINT "room_invites_helper_id_helpers_id_fk" FOREIGN KEY ("helper_id") REFERENCES "public"."helpers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_invites" ADD CONSTRAINT "room_invites_engagement_id_engagements_id_fk" FOREIGN KEY ("engagement_id") REFERENCES "public"."engagements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "room_audit_invite_idx" ON "room_audit" USING btree ("invite_id","action");--> statement-breakpoint
CREATE UNIQUE INDEX "room_invites_slot_idx" ON "room_invites" USING btree ("matter_id") WHERE status in ('pending', 'accepted');--> statement-breakpoint
CREATE INDEX "room_invites_invitee_idx" ON "room_invites" USING btree ("invitee");--> statement-breakpoint
CREATE UNIQUE INDEX "events_dedupe_idx" ON "events" USING btree ("matter_id","dedupe_key");--> statement-breakpoint
CREATE FUNCTION prevent_room_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'room audit is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER room_audit_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON room_audit
FOR EACH STATEMENT EXECUTE FUNCTION prevent_room_audit_mutation();
SQL
destructive_hits "$TMP/m.sql" >/dev/null && no "causius 0005_case_space passes whole" || ok "causius 0005_case_space passes whole"

# The real thing: every botsmann migration must pass, or the deploy aborts.
BOTS="${BOTSMANN_REPO:-$HOME/dev/botsmann}/supabase/migrations"
if [ -d "$BOTS" ]; then
  hits=0
  for f in "$BOTS"/[0-9]*.sql; do
    destructive_hits "$f" >/dev/null && { hits=$((hits+1)); echo "      $(basename "$f")"; }
  done
  [ "$hits" -eq 0 ] \
    && ok "all of botsmann's real migrations pass the guard" \
    || no "$hits botsmann migration(s) would abort the deploy"
else
  echo "  · botsmann checkout not present — skipping the real-migration check"
fi

echo
echo "apps.conf — every declared schema is one the script accepts"
while IFS='|' read -r name _ _ _ _ db _; do
  case "$name" in ''|\#*) continue;; esac
  case "$db" in
    supabase:*)
      if schema_from_db "$db" >/dev/null 2>&1; then
        ok "$name declares a valid schema ($db)"
      else
        no "$name declares '$db', which apply-schema.sh refuses"
      fi
      ;;
  esac
done < "$MANIFEST"

botsmann_db=$(grep '^botsmann|' "$MANIFEST" | cut -d'|' -f6)
eq "supabase:botsmann" "$botsmann_db" "botsmann is wired to a schema (it was '-', which skipped the step)"

echo
echo
echo "migration_dirs — ONE list, shared with the deploy-ready gate"
# The gate fails a build when an app ships migrations while declaring db=-.
# It must look exactly where the applier looks, or it starts lying in the other
# direction: passing an app whose migrations sit in a directory it never checks.
eq "/r/packages/database/drizzle
/r/app/drizzle
/r/app/src/lib/db/migrations
/r/drizzle
/r/src/lib/db/migrations" "$(migration_dirs drizzle /r app)" "drizzle candidates, in the applier's own order"
eq "/r/app/supabase/migrations
/r/supabase/migrations" "$(migration_dirs supabase /r app)" "supabase candidates — app_dir first, then repo root"
eq "/r/app/prisma/migrations" "$(migration_dirs prisma /r app)" "prisma has exactly one home"
eq "/r/./drizzle" "$(migration_dirs drizzle /r . | sed -n 2p)" "an app_dir of '.' still yields a usable path"
migration_dirs nonsense /r . >/dev/null 2>&1 \
  && no "an unknown layout must fail, not silently return nothing" \
  || ok "an unknown layout fails loudly rather than reporting no migrations"


# ── The app's role can use the tables its migrations create ─────────────────
# skif, 2026-09-25: "schema applied ✓", 14 tables, and the app's own role could
# read none of them, because migrations run as postgres. heidi only worked via
# default privileges someone set by hand; kivvi still cannot read five tables.
g=$(app_role_default_privileges_sql skif public)
for want in \
  "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO skif;" \
  "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO skif;" \
  "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO skif;"; do
  grep -qxF "$want" <<<"$g" && ok "defaults: $want" || no "defaults missing: $want"
done

# NEVER re-grant existing tables. kivvi's immutable-books spec plans to REVOKE
# UPDATE, DELETE on its append-only audit log; a GRANT on ALL TABLES every
# deploy would silently undo that each time. Defaults touch only NEW tables,
# so a migration's own REVOKE (which runs after its CREATE) still wins.
grep -q "ON ALL TABLES" <<<"$g" \
  && no "the access step re-grants EXISTING tables — it would undo a deliberate REVOKE on every deploy" \
  || ok "existing tables are never re-granted, so a deliberate REVOKE survives deploys"
grep -qE "GRANT ALL( |$)" <<<"$g" \
  && no "the default grant is ALL — TRUNCATE, REFERENCES and TRIGGER are not the app's by default" \
  || ok "the default grant is plain DML, not ALL"

# The defaults must be set BEFORE the migration batch: they only cover tables
# created after they exist, so setting them afterwards would leave every table
# of a brand-new app's first deploy unreadable — the exact skif case.
defaults_at=$(grep -n '^set_app_role_defaults || exit 1$' "$SCRIPT" | cut -d: -f1)
batch_at=$(grep -n '^run_sql -q < "\$BATCH"$' "$SCRIPT" | cut -d: -f1)
report_at=$(grep -n '^ensure_app_role_access || exit 1$' "$SCRIPT" | cut -d: -f1)
{ [ -n "$defaults_at" ] && [ -n "$batch_at" ] && [ -n "$report_at" ] \
  && [ "$defaults_at" -lt "$batch_at" ] && [ "$batch_at" -lt "$report_at" ]; } \
  && ok "defaults are set before the migrations run, and access is checked after" \
  || no "defaults must be set BEFORE the batch (got defaults=$defaults_at batch=$batch_at report=$report_at)"

# The role and schema are interpolated into SQL, so anything that is not a
# plain identifier is refused rather than quoted.
for evil in "skif; DROP DATABASE loki" "Skif" "sk-if" "" "skif'--"; do
  app_role_default_privileges_sql "$evil" public >/dev/null 2>&1 \
    && no "defaults accepted a non-identifier role: '$evil'" \
    || ok "defaults refuse the role '$evil'"
done
app_role_default_privileges_sql skif "public; DROP SCHEMA public" >/dev/null 2>&1 \
  && no "defaults accepted a non-identifier schema" \
  || ok "defaults refuse a non-identifier schema"

q=$(app_role_unreadable_tables_sql skif public)
grep -qF "has_table_privilege('skif', c.oid, 'SELECT')" <<<"$q" \
  && ok "the check asks whether the APP role can read, not whether tables exist" \
  || no "the readability check does not test the app role's privilege"
grep -qF "c.relname <> '_deploy_schema_history'" <<<"$q" \
  && ok "the deploy's own ledger is not reported (the app never reads it)" \
  || no "the ledger table would be reported as unreadable on every app"
app_role_unreadable_tables_sql "skif'; --" public >/dev/null 2>&1 \
  && no "the check accepted a non-identifier role" \
  || ok "the check refuses a non-identifier role"


printf 'apply-schema: %d passed, %d failed\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
