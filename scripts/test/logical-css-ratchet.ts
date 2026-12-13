/**
 * Layout that names a side by "left" or "right" does not mirror for a
 * right-to-left language (redesign PRD 2.10, item R3.1). The app has many
 * such classes from before; this is a ratchet: the count may fall, never
 * rise. New code uses the start/end forms, which mirror by themselves:
 *
 *   ml-2 → ms-2    mr-2 → me-2    pl-2 → ps-2    pr-2 → pe-2
 *   left-0 → start-0    right-0 → end-0
 *   text-left → text-start    text-right → text-end
 *   border-l → border-s    border-r → border-e
 *   rounded-l → rounded-s  rounded-r → rounded-e  (tl → ss, tr → se, bl → es, br → ee)
 *   in CSS: margin-left → margin-inline-start, left: → inset-inline-start:
 *
 * Not everything should mirror: a terminal, code, a chart's axis and a
 * drawing's coordinates stay left-to-right. Those are why this is a count and
 * not a ban. When you convert some, lower BASELINE in the same change.
 *
 *   npx tsx scripts/test/logical-css-ratchet.ts
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

/** The count on 11 Dec 2026. Lower it when you convert; never raise it. */
const BASELINE = 441;

const CLASS_RE =
  /(?<![\w-])-?(?:(?:ml|mr|pl|pr)-(?:\[|\d|px\b|auto\b)|(?:left|right)-(?:\[|\d|px\b|full\b|auto\b)|text-(?:left|right)\b|(?:border|rounded)-(?:l|r|tl|tr|bl|br)(?![\w])|(?:float|clear)-(?:left|right)\b)/g;
const CSS_RE =
  /(?:margin|padding|border)-(?:left|right)\b|(?<![\w-])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)\b|float\s*:\s*(?:left|right)\b/g;

function files(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files(full, out);
    else if (/\.(tsx|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const perFile: Array<[string, number]> = [];
let total = 0;
for (const file of files("src")) {
  const text = fs.readFileSync(file, "utf8");
  const n = file.endsWith(".css")
    ? (text.match(CSS_RE)?.length ?? 0) + (text.match(CLASS_RE)?.length ?? 0)
    : (text.match(CLASS_RE)?.length ?? 0);
  if (n > 0) perFile.push([file, n]);
  total += n;
}

if (process.argv.includes("--list")) {
  for (const [file, n] of perFile.sort((a, b) => b[1] - a[1]).slice(0, 25))
    console.log(String(n).padStart(4), file);
}

assert.ok(
  total <= BASELINE,
  `${total} uses of left/right layout under src/, ${total - BASELINE} more than the ${BASELINE} allowed. ` +
    `Use the start/end form (ms-, me-, ps-, pe-, start-, end-, text-start, border-s, rounded-s): it mirrors for right-to-left languages. ` +
    `Run with --list to see where they are.`,
);
if (total < BASELINE)
  console.log(
    `logical-css-ratchet: ${total} now, ${BASELINE - total} fewer than the baseline. Lower BASELINE to ${total}.`,
  );
console.log(`logical-css-ratchet: ok (${total} left/right uses, none added)`);
