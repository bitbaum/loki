/**
 * The one way two email addresses are compared (Skif DLE-24 S2): Unicode
 * NFKC, then lowercase, then trimmed. NFKC folds look-alike forms (a
 * full-width "ａ", a ligature) into one spelling, so an invite for one
 * spelling cannot be taken, or dodged, with another.
 *
 * Applied on BOTH sides: here on the value a request carries, and in SQL on
 * the stored column with the same function (emailMatchesSql), so a row
 * written before this rule still compares equal.
 */
import { sql, type SQL, type AnyColumn } from "drizzle-orm";

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? "").normalize("NFKC").toLowerCase().trim();
}

/** SQL: the stored column, normalized like normalizeEmail, equals `email`. */
export function emailMatchesSql(column: AnyColumn | SQL, email: string): SQL {
  return sql`lower(btrim(normalize(${column}, NFKC))) = ${normalizeEmail(email)}`;
}

/** SQL: two stored address columns are the same address, by the same rule. */
export function emailColumnsMatchSql(a: AnyColumn | SQL, b: AnyColumn | SQL): SQL {
  return sql`lower(btrim(normalize(${a}, NFKC))) = lower(btrim(normalize(${b}, NFKC)))`;
}
