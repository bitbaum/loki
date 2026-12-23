import type { LinkOutcome } from "@/components/auth/LinkDecision";
import { DECLINE_REASONS, type DeclineReason } from "@/lib/feedback/decision-link";

export const REPORTS_WAY = { href: "/inbox/reports", label: "Open the Inbox" };

const REASON_LABEL: Record<DeclineReason, string> = {
  "not-now": "Not now",
  "out-of-scope": "Out of scope",
  "needs-quote": "Needs a quote",
  duplicate: "Duplicate",
};

/** Declined, with the reasons that may be added to it (sheet p-link-f-declined). */
export function declinedOutcome(title: string, chosen: DeclineReason | null): LinkOutcome {
  return {
    title,
    body: "Nothing is built. The sender is told in their own words. Add a reason if you like. It only labels it.",
    main: REPORTS_WAY,
    reasons: DECLINE_REASONS.map((code) => ({ code, label: REASON_LABEL[code] })),
    chosen,
  };
}
