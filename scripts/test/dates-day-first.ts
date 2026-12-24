/**
 * Every date a person reads has its day first and its month in letters
 * (redesign PRD R133 item 8). `toLocaleDateString()` with no locale follows
 * the browser's language, so an English browser in Zurich drew 10/29/2026.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { formatViewerDate } from "../../src/lib/dates";

assert.equal(formatViewerDate("2026-10-29T10:00:00Z"), "29 Oct 2026");

const LOOSE =
  /toLocale(?:Date|Time)String\(\s*(?:\)|undefined|\[\]|"en-US")|toLocaleString\(\s*(?:undefined|\[\])|new Date\([^)]*\)\.toLocaleString\(\s*\)/;
const found: string[] = [];
const walk = (dir: string) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (/\.tsx?$/.test(entry.name))
      readFileSync(path, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (LOOSE.test(line)) found.push(`${path}:${i + 1}`);
        });
  }
};
walk("src");
assert.deepEqual(found, [], "a date drawn in the browser's own order; use lib/dates or en-GB");
console.log("dates-day-first: ok");
