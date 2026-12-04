#!/usr/bin/env bash
#
# The data-site loop on one machine, against a THROWAWAY database — never a
# real one: a PGlite-backed Postgres on 127.0.0.1, Loki's schema, the
# read-only sites_reader role, and (optionally) the bitbaum/sites engine.
#
#   bash scripts/dev/sites-local.sh up [--engine <path to bitbaum/sites>]
#   bash scripts/dev/sites-local.sh test      # sites-db + sites-engine-e2e
#   bash scripts/dev/sites-local.sh down
#
# State lives in $SITES_LOCAL_DIR (default: a fresh dir under $TMPDIR).
# PGlite is not a Loki dependency: PGLITE_MODULE names its dist/index.js, or
# the first installed copy under ~/dev/*/node_modules is used.
#
# The schema comes from `drizzle-kit export` (the schema files), because the
# drizzle/*.sql journal does not replay from empty (ci.yml says why). The one
# pgvector column becomes real[]: PGlite here has no vector, and nothing on the
# sites path reads embeddings.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
DIR="${SITES_LOCAL_DIR:-${TMPDIR:-/tmp}/loki-sites-local}"
PORT="${SITES_LOCAL_PG_PORT:-54329}"
ENGINE_PORT="${SITES_LOCAL_ENGINE_PORT:-4042}"
URL="postgres://postgres@127.0.0.1:$PORT/postgres"
mkdir -p "$DIR"

pglite() {
  if [ -n "${PGLITE_MODULE:-}" ]; then printf '%s' "$PGLITE_MODULE"; return; fi
  local f
  for f in "$ROOT"/node_modules/@electric-sql/pglite/dist/index.js "$HOME"/dev/*/node_modules/@electric-sql/pglite/dist/index.js; do
    [ -f "$f" ] && { printf '%s' "$f"; return; }
  done
  echo "no @electric-sql/pglite found — set PGLITE_MODULE=<…/pglite/dist/index.js>" >&2
  return 1
}

stop() {
  local p
  for p in engine pg; do
    if [ -f "$DIR/$p.pid" ]; then kill "$(cat "$DIR/$p.pid")" 2>/dev/null || true; rm -f "$DIR/$p.pid"; fi
  done
}

sql_file() { # <file> — run a SQL file through Loki's own postgres.js
  (cd "$ROOT" && node -e '
    const postgres = require("postgres");
    const sql = postgres(process.argv[1], { max: 1, onnotice: () => {} });
    sql.unsafe(require("fs").readFileSync(process.argv[2], "utf8"))
      .then(() => sql.end(), (e) => { console.error(e.message); process.exit(1); });
  ' "$URL" "$1")
}

up() {
  local engine=""
  [ "${1:-}" = "--engine" ] && engine="${2:?--engine needs the bitbaum/sites checkout}"
  stop
  rm -rf "$DIR/pgdata" "$DIR/pg.log" "$DIR/engine.log"
  node "$ROOT/scripts/dev/pglite-pg.mjs" "$(pglite)" "$DIR/pgdata" "$PORT" >"$DIR/pg.log" 2>&1 </dev/null &
  echo $! >"$DIR/pg.pid"
  for _ in $(seq 1 30); do grep -q 'pglite shim on' "$DIR/pg.log" && break; sleep 1; done
  grep -q 'pglite shim on' "$DIR/pg.log" || { cat "$DIR/pg.log"; exit 1; }

  (cd "$ROOT" && DATABASE_URL="postgres://x@127.0.0.1:1/x" node_modules/.bin/drizzle-kit export --sql 2>/dev/null) \
    | grep -v '^◇' | sed 's/vector([0-9]*)/real[]/' >"$DIR/schema.sql"
  sql_file "$DIR/schema.sql"
  # The engine's role, then the grant exactly as migration 0141 writes it.
  printf 'CREATE ROLE sites_reader NOLOGIN;\n' >"$DIR/role.sql"
  sed -n '/^DO \$\$/,/^END \$\$;/p' "$ROOT"/drizzle/*_sites.sql >>"$DIR/role.sql"
  sql_file "$DIR/role.sql"
  echo "database: $URL ($(grep -c '^CREATE TABLE' "$DIR/schema.sql") tables)"

  if [ -n "$engine" ]; then
    [ -d "$engine/node_modules" ] || (cd "$engine" && pnpm install --frozen-lockfile >/dev/null)
    (cd "$engine" && node scripts/copy-fonts.mjs >/dev/null)
    # The redirect is on the subshell and it execs: a backgrounded `cd && cmd`
    # list would keep the caller's stdout open (a pipe never closes) and $!
    # would name the subshell, not the engine.
    (cd "$engine" && SITES_DATABASE_URL="$URL" exec node_modules/.bin/next dev -p "$ENGINE_PORT" -H 127.0.0.1) \
      >"$DIR/engine.log" 2>&1 </dev/null &
    echo $! >"$DIR/engine.pid"
    for _ in $(seq 1 90); do
      [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 3 "http://127.0.0.1:$ENGINE_PORT/" || true)" = 200 ] && break
      sleep 2
    done
    echo "engine:   http://127.0.0.1:$ENGINE_PORT (log $DIR/engine.log)"
    echo "note: next dev rewrites the engine checkout's AGENTS.md and next-env.d.ts — git checkout -- them after"
  fi
  echo "next:     TEST_DATABASE_URL=$URL SITES_ENGINE_URL=http://127.0.0.1:$ENGINE_PORT pnpm run test:sites-e2e"
}

case "${1:-}" in
  up) shift; up "$@" ;;
  test)
    cd "$ROOT"
    TEST_DATABASE_URL="$URL" npx tsx scripts/test/sites-db.ts
    TEST_DATABASE_URL="$URL" SITES_ENGINE_URL="http://127.0.0.1:$ENGINE_PORT" npx tsx scripts/test/sites-engine-e2e.ts
    ;;
  down) stop; echo "stopped (data in $DIR)" ;;
  *) echo "usage: sites-local.sh up [--engine <sites checkout>] | test | down" >&2; exit 2 ;;
esac
