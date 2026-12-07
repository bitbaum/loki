/**
 * The 90-day retention on client addresses (db/queries/retention.ts, Skif
 * DLE-24 S6): the shell audit's IPs are nulled after 90 days (rows stay),
 * sessions that expired over 90 days ago are deleted, the job is on a daily
 * timer, and /privacy says so. Reads the statements' SQL; no database.
 * Run: npx tsx scripts/test/retention-purge.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

async function main() {
  const r = await import("@/db/queries/retention");
  const now = new Date("2027-03-31T12:00:00Z");
  assert.equal(r.IP_RETENTION_DAYS, 90);
  assert.equal(r.retentionCutoff(now).toISOString(), "2026-12-31T12:00:00.000Z");

  const q = r.retentionQueries(now);
  const audit = q.auditIps.toSQL();
  assert.match(audit.sql, /^update "shell_audit_events" set "ip" = \$1/);
  assert.match(audit.sql, /"created_at" < \$\d/);
  assert.match(audit.sql, /"ip" is not null/);
  assert.equal(audit.params[0], null);
  assert.ok(!/delete/i.test(audit.sql), "audit rows are never deleted");

  const sessions = q.expiredSessions.toSQL();
  assert.match(sessions.sql, /^delete from "auth_sessions"/);
  assert.match(sessions.sql, /"expires_at" < \$1/);
  assert.equal(
    (sessions.params[0] as Date).toISOString?.() ?? String(sessions.params[0]),
    "2026-12-31T12:00:00.000Z",
  );

  const installer = readFileSync("scripts/install-hetzner-crons.sh", "utf8");
  assert.match(installer, /\[purge-retention\]="\d\d:\d\d"/, "daily timer");
  const route = readFileSync("src/app/api/crons/purge-retention/route.ts", "utf8");
  assert.match(route, /requireCronAuth/);

  const privacy = readFileSync("src/app/privacy/page.tsx", "utf8");
  assert.match(privacy, /90 days/, "the privacy text names the 90 days");

  console.log("✓ retention-purge: audit IPs fade at 90 days, expired sessions go, timer + privacy");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
