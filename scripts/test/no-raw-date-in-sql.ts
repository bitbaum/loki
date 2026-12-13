/**
 * A Date is never handed raw to a `sql` template.
 *
 * WHY THIS EXISTS
 *
 * postgres-js cannot serialise a `Date` passed as a parameter of a raw
 * `sql\`…\`` template (drizzle gives it no column type to go by). The query
 * throws "The "string" argument must be of type string … Received an instance
 * of Date". Two of them were on main on 11 Dec 2026, both silent:
 *
 *   - `confirmWaitlist`: every "confirm your email" link of the waitlist
 *     failed, while sign-ups were paused and the waitlist was the only door;
 *   - `getRevenueSummary`: the owner's Revenue card caught the error and
 *     rendered nothing, so the first revenue number was never shown.
 *
 * Typed helpers (`gt(column, date)`, `.values({ at: date })`) are fine: the
 * column says how to write it. In a `sql` template the time goes in as text
 * with its type: `${at.toISOString()}::timestamptz`.
 *
 * This reads the source for the usual names a Date goes by. It cannot see
 * every Date, so the two fixed queries also have tests that run them
 * (scripts/test/sql-dates-db.ts).
 *
 * Run: npx tsx scripts/test/no-raw-date-in-sql.ts
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = join(__dirname, "../..");
/** Names a Date usually has here. A column or a number under one of these is listed below. */
const DATE_NAMES =
  /\$\{\s*(now|since|until|cutoff|before|after|deadline|expiresAt|startedAt|sinceDate|from|to|start|end|at|when|day|date|new Date\([^}]*\))\s*\}/g;
/** Places where that name is not a Date, with what it is. */
const NOT_A_DATE: Record<string, string> = {};

const offenders: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name !== "node_modules") walk(p);
      continue;
    }
    if (!/\.tsx?$/.test(name)) continue;
    // Without comments: the history of the bug is allowed to be written down.
    const text = readFileSync(p, "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
      .replace(/(^|[^:])\/\/.*$/gm, (c, lead: string) => lead + " ".repeat(c.length - lead.length));
    if (!text.includes("sql`")) continue;
    // Every `sql` template, single or many lines; nested templates are rare
    // enough here that the first closing backtick ends it.
    for (const m of text.matchAll(/\bsql(?:<[^>]*>)?`([^`]*)`/g)) {
      for (const hit of m[1]!.matchAll(DATE_NAMES)) {
        const rel = relative(ROOT, p);
        const key = `${rel}:${hit[1]}`;
        if (NOT_A_DATE[key]) continue;
        const line = text.slice(0, m.index! + m[0].indexOf(hit[0])).split("\n").length;
        offenders.push(`${rel}:${line}  \${${hit[1]}} in a sql template`);
      }
    }
  }
};
walk(join(ROOT, "src"));

if (offenders.length > 0) {
  console.error(
    `A Date handed raw to a sql template throws at run time. Write \${x.toISOString()}::timestamptz, or use a typed helper (gt, lt, eq). If the name is not a Date, list it in NOT_A_DATE with what it is.\n\n  ${offenders.join("\n  ")}\n`,
  );
  process.exit(1);
}
console.log("✓ no raw Date in a sql template");
