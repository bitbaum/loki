// Did this deploy make the live page worse on a phone?
//
// The deploy used to prove only that the site answered 200. An agent's change
// can pass its tests and its checks, deploy green, and still leave the page
// scrolling sideways on a phone, throwing in the browser, showing broken
// images, or with most of its content gone — and on autopilot nobody looks
// (George, 2026-09-26: "can it get better and better on autopilot?"). This
// compares what a headless phone saw BEFORE the deploy with what it sees
// AFTER, and names what got worse. Pure, so scripts/test/page-check-compare.ts
// pins every rule; page-check.mjs does the looking.
//
// Only deltas: a page that already scrolled sideways, or already logged an
// error from someone else's script, is not this change's fault. A change that
// ADDS the problem is. No baseline (first deploy, or the old page was down)
// means nothing to compare — reported, never treated as a regression.

import fs from "node:fs";

/** Content lost beyond this share of the visible text reads as a broken page. */
export const TEXT_LOSS_LIMIT = 0.5;

/** A page shortened on purpose must still be a page: below this it is treated as empty. */
export const SHORTER_ON_PURPOSE_FLOOR = 200;

/** How far ahead a product may declare a shorter page. Longer than this is a standing switch-off, and is refused. */
export const SHORTER_ON_PURPOSE_DAYS = 7;

/**
 * A REDESIGN IS NOT A WIPE. The text rule cannot tell them apart: Heidi's
 * phone home page went from eleven screens to two on purpose (heidi#573,
 * 2026-12-23), read as "most of the page's text disappeared", and was rolled
 * back. A product can now say so, with an end date: the deploy workflow's
 * `accept-shorter-page-until` (YYYY-MM-DD, UTC). Until that day the text rule
 * alone is a note; every other rule still rolls back. The date ends by itself,
 * so the declaration cannot stay behind and hide the next real wipe, and a
 * date more than `SHORTER_ON_PURPOSE_DAYS` ahead is not accepted at all.
 * @param {string | undefined} until
 * @param {Date} now
 * @returns {{ accepted: boolean, why?: string }}
 */
export function shorterOnPurpose(until, now) {
  const value = (until ?? "").trim();
  if (!value) return { accepted: false };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    return { accepted: false, why: `"${value}" is not a date (YYYY-MM-DD)` };
  const end = Date.parse(`${value}T23:59:59Z`);
  if (Number.isNaN(end)) return { accepted: false, why: `"${value}" is not a date (YYYY-MM-DD)` };
  if (now.getTime() > end) return { accepted: false, why: `the declaration ended on ${value}` };
  if (end - now.getTime() > (SHORTER_ON_PURPOSE_DAYS + 1) * 86_400_000)
    return { accepted: false, why: `${value} is more than ${SHORTER_ON_PURPOSE_DAYS} days ahead` };
  return { accepted: true };
}

/**
 * Is this image another site's content rather than the page's own? Either it
 * comes from another origin, or it is the site's proxy of another site's
 * address (`/api/preview-image?u=https://…`). Whether those load depends on the
 * other site, not on the deploy: biaslens#293 was rolled back (2026-12-18) for
 * two news thumbnails that the news site refused to the box, on the OLD release
 * as much as the new. They are reported, never a reason to roll back.
 * @param {string} src
 * @param {string} pageUrl
 */
export function isOutsideImage(src, pageUrl) {
  let url;
  try {
    url = new URL(src, pageUrl);
  } catch {
    return false;
  }
  if (url.protocol === "data:" || url.protocol === "blob:") return false;
  if (url.origin !== new URL(pageUrl).origin) return true;
  for (const value of url.searchParams.values()) if (/^https?:\/\//i.test(value)) return true;
  return false;
}

/**
 * @typedef {{
 *   ok: boolean,
 *   status: number | null,
 *   overflowX: boolean,
 *   errors: number,
 *   errorTexts?: string[],
 *   brokenImages: number,
 *   brokenImageSrcs?: string[],
 *   outsideBrokenImages?: number,
 *   textLength: number,
 *   headings: number,
 *   gated?: boolean,
 * }} PageCheck
 */

/**
 * @param {PageCheck | null} before
 * @param {PageCheck} after
 * @param {{ shorterOnPurpose?: boolean }} [declared] what the product said about this deploy (`shorterOnPurpose`)
 * @returns {{ regressions: string[], notes: string[] }}
 */
export function comparePageChecks(before, after, declared = {}) {
  const regressions = [];
  const notes = [];
  if (!after.ok) {
    // Verify public URL already failed the deploy for a down site; say it here
    // too so the reason is in one place.
    regressions.push(`the page no longer loads (HTTP ${after.status ?? "no answer"})`);
    return { regressions, notes };
  }
  // A site that goes behind an access code (a client preview) or comes out
  // from behind one is not the same page before and after: one side is the
  // code page. Comparing them read a preview gate as "most of the text
  // disappeared" and rolled it back (farmaciadelparco, 2026-10-15). The gate
  // says so in an X-Access-Gate header; across that change there is no
  // baseline. Gated on BOTH sides is the same page and is compared as usual.
  const gateChanged = !!before && !!before.gated !== !!after.gated;
  if (gateChanged) {
    notes.push(
      after.gated
        ? "the site is now behind an access code — the code page is not compared with the open site"
        : "the site came out from behind its access code — nothing earlier to compare with",
    );
  }
  if (!before || !before.ok || gateChanged) {
    if (!gateChanged) notes.push("no earlier version to compare with — checked on its own");
    if (after.overflowX) notes.push("the page scrolls sideways on a phone");
    if (after.errors > 0) notes.push(`${after.errors} script error(s) in the browser`);
    if (after.brokenImages > 0) notes.push(`${after.brokenImages} broken image(s)`);
    return { regressions, notes };
  }
  if (after.overflowX && !before.overflowX) {
    regressions.push("the page now scrolls sideways on a phone");
  }
  if (after.errors > before.errors) {
    regressions.push(`new script errors in the browser (${before.errors} → ${after.errors})`);
    // What they said, minus what was already there before the deploy.
    const old = new Set(before.errorTexts ?? []);
    for (const text of (after.errorTexts ?? []).filter((t) => !old.has(t)))
      notes.push(`browser error: ${text}`);
  }
  if (after.brokenImages > before.brokenImages) {
    regressions.push(`images broke (${before.brokenImages} → ${after.brokenImages} broken)`);
    const old = new Set(before.brokenImageSrcs ?? []);
    for (const src of (after.brokenImageSrcs ?? []).filter((s) => !old.has(s)))
      notes.push(`broken image: ${src}`);
  }
  if ((after.outsideBrokenImages ?? 0) > 0) {
    notes.push(
      `${after.outsideBrokenImages} image(s) from other sites did not load (not counted: their site, not this deploy)`,
    );
  }
  if (before.textLength > 0 && after.textLength < before.textLength * (1 - TEXT_LOSS_LIMIT)) {
    const lost = `(${before.textLength} → ${after.textLength} characters)`;
    if (
      declared.shorterOnPurpose &&
      after.textLength >= SHORTER_ON_PURPOSE_FLOOR &&
      after.headings > 0
    )
      notes.push(
        `the page is much shorter ${lost}: declared on purpose for this deploy, so not rolled back`,
      );
    else regressions.push(`most of the page's text disappeared ${lost}`);
  }
  if (before.headings > 0 && after.headings === 0) {
    regressions.push("every heading disappeared");
  }
  return { regressions, notes };
}

// CLI: node page-check-compare.mjs before.json after.json
// ACCEPT_SHORTER_PAGE_UNTIL=YYYY-MM-DD: see `shorterOnPurpose`.
// Exit 0 = not worse, 2 = worse (the reasons are printed), 1 = unusable input.
if (import.meta.url === `file://${process.argv[1]}`) {
  const read = (p) => {
    try {
      return JSON.parse(fs.readFileSync(p, "utf8"));
    } catch {
      return null;
    }
  };
  const before = read(process.argv[2]);
  const after = read(process.argv[3]);
  if (!after) {
    console.error("page-check: no reading of the page after the deploy");
    process.exit(1);
  }
  const purpose = shorterOnPurpose(process.env.ACCEPT_SHORTER_PAGE_UNTIL, new Date());
  if (purpose.why) console.log(`note: accept-shorter-page-until is ignored: ${purpose.why}`);
  const { regressions, notes } = comparePageChecks(before, after, {
    shorterOnPurpose: purpose.accepted,
  });
  for (const n of notes) console.log(`note: ${n}`);
  for (const r of regressions) console.log(`WORSE: ${r}`);
  process.exit(regressions.length ? 2 : 0);
}
