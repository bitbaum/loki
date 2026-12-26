import { sql } from "drizzle-orm";
import { probeWithin, type DbState } from "@bitbaum/sitekit/health";
import { getDb, isDatabaseConfigured } from "@/lib/db/client";

/**
 * This product's part of /api/health: which table proves that the app can
 * read its own data. What "ok" means, how the commit is read and what the
 * response looks like are the site package's (`@bitbaum/sitekit/health`), the
 * same in every product.
 *
 * "db up" means more than "the server answered": the app's own role can READ
 * its own users table. A migration once created a table the app could not
 * read (vitareba), and `SELECT 1` was green throughout.
 */
export function probeDatabase(timeoutMs = 2_000): Promise<DbState> {
  return probeWithin(
    isDatabaseConfigured(),
    () => getDb().execute(sql`select 1 from users limit 1`),
    timeoutMs,
  );
}
