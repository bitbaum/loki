/**
 * What a finished run shipped — PR, diff, CI, deploy, live preview — for
 * Terminal and project Done. Pure presentation over the fix ledger
 * (`payload.fix`); never invents a second grade of the attempt.
 *
 * Diffs and CI live on GitHub for the PR the ledger already named: we link
 * them rather than re-store blobs. Before/after screenshots are not captured
 * yet; the live page URL is the preview when deploy (or merge-without-deploy)
 * says the change is worth opening.
 */

import {
  describeRunShipping,
  normalizeRunShipping,
  shippingLanded,
  type RunShipping,
} from "@/lib/control-run-shipping";
import { AUTO_SHIP_HOLD, autoShipHoldNote, type AutoShipHold } from "@/lib/feedback/auto-ship";
import {
  FIX_SHIP_STATE,
  livePageHref,
  type FixShipping,
} from "@/lib/feedback/fix-shipping";

export type RunOutcomeArtifacts = {
  /** Short line from describeRunShipping, or null when the ledger adds nothing. */
  line: string | null;
  shipping: RunShipping;
  prNumber?: number;
  prUrl?: string;
  /** GitHub "Files changed" for this PR — the readable diff. */
  diffUrl?: string;
  /** Same PR page; GitHub's checks UI is the CI truth. */
  checksUrl?: string;
  /** One short CI line, or null when CI is not the open question. */
  ciLabel?: string | null;
  deployUrl?: string;
  deployLabel?: string;
  /** Project live URL when the change is worth opening. */
  previewUrl?: string;
  previewLabel?: string;
};

/**
 * Build the artifact links a captain needs without leaving Loki's shell for
 * the primary facts. Returns null when there is no usable ledger.
 */
export function buildRunOutcomeArtifacts(
  fix: FixShipping | null | undefined,
  opts: { liveUrl?: string | null; reportedPath?: string | null } = {},
): RunOutcomeArtifacts | null {
  const shipping = normalizeRunShipping(fix);
  if (!shipping) return null;

  const prUrl = typeof fix?.pr?.url === "string" ? fix.pr.url : shipping.prUrl;
  const prNumber = fix?.pr?.number ?? shipping.prNumber;
  const line = describeRunShipping(shipping);

  const diffUrl = prUrl ? `${prUrl.replace(/\/$/, "")}/files` : undefined;
  const checksUrl = prUrl;

  const ciLabel = ciLabelFor(fix, shipping);
  const deployUrl =
    typeof fix?.deploy?.url === "string" && fix.deploy.url ? fix.deploy.url : undefined;
  const deployLabel = deployLabelFor(fix, shipping);

  const preview = previewFor(fix, shipping, opts);

  // Drop the whole block when nothing actionable remains (no_evidence / pushed
  // already yield null from describeRunShipping and have no PR to open).
  if (!line && !prUrl && !preview?.url) return null;

  return {
    line,
    shipping,
    ...(prNumber !== undefined ? { prNumber } : {}),
    ...(prUrl ? { prUrl } : {}),
    ...(diffUrl ? { diffUrl } : {}),
    ...(checksUrl ? { checksUrl } : {}),
    ciLabel: ciLabel ?? null,
    ...(deployUrl ? { deployUrl } : {}),
    ...(deployLabel ? { deployLabel } : {}),
    ...(preview?.url ? { previewUrl: preview.url } : {}),
    ...(preview?.label ? { previewLabel: preview.label } : {}),
  };
}

function ciLabelFor(
  fix: FixShipping | null | undefined,
  shipping: RunShipping,
): string | null {
  if (shipping.state !== FIX_SHIP_STATE.PR_OPEN) {
    if (
      shipping.state === FIX_SHIP_STATE.MERGED ||
      shipping.state === FIX_SHIP_STATE.DEPLOYING ||
      shipping.state === FIX_SHIP_STATE.DEPLOYED ||
      shipping.state === FIX_SHIP_STATE.DEPLOY_FAILED
    ) {
      return "CI passed (merged)";
    }
    return null;
  }
  const hold = fix?.autoShipHold as AutoShipHold | undefined;
  if (hold === AUTO_SHIP_HOLD.CHECKS_NOT_GREEN) return "CI running or red";
  if (hold === AUTO_SHIP_HOLD.NO_CHECKS) return "No CI checks on this repo";
  if (hold === AUTO_SHIP_HOLD.NOT_MERGEABLE) return "PR blocked (draft or conflicts)";
  if (hold === AUTO_SHIP_HOLD.MERGE_UNKNOWN) return "GitHub still computing mergeability";
  if (fix?.unverified) return "CI unverified — open the PR";
  if (hold && autoShipHoldNote(hold)) return "Waiting before merge";
  return "CI on the pull request";
}

function deployLabelFor(
  fix: FixShipping | null | undefined,
  shipping: RunShipping,
): string | undefined {
  switch (shipping.state) {
    case FIX_SHIP_STATE.DEPLOYING:
      return `${fix?.deploy?.name ?? "Deploy"} running`;
    case FIX_SHIP_STATE.DEPLOYED:
      return `${fix?.deploy?.name ?? "Deploy"} succeeded`;
    case FIX_SHIP_STATE.DEPLOY_FAILED:
      return `${fix?.deploy?.name ?? "Deploy"} failed`;
    case FIX_SHIP_STATE.MERGED:
      return "No deploy workflow on the merge commit";
    default:
      return undefined;
  }
}

function previewFor(
  fix: FixShipping | null | undefined,
  shipping: RunShipping,
  opts: { liveUrl?: string | null; reportedPath?: string | null },
): { url: string; label: string } | null {
  const href = livePageHref(opts.liveUrl, null, opts.reportedPath ?? null);
  if (!href) return null;
  if (shippingLanded(shipping) || shipping.state === FIX_SHIP_STATE.MERGED) {
    return {
      url: href,
      label: shippingLanded(shipping) ? "Open live page" : "Open live page (deploy not seen)",
    };
  }
  // Open PR: still useful as "what the site looks like today" vs the diff.
  if (shipping.state === FIX_SHIP_STATE.PR_OPEN && fix?.pr) {
    return { url: href, label: "Open live page (change not merged yet)" };
  }
  return null;
}
