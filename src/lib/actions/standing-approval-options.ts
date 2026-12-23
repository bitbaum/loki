/**
 * What a standing approval may cover, and the words Settings shows for it.
 *
 * Apart from standing-approval.ts because Settings draws this in the browser:
 * the verdict there reads calendar times through the server's own tools, and
 * importing it put child_process in the page's bundle (22 Dec 2026).
 */
import { ACTION_TYPE, type ActionType } from "@/lib/constants/statuses";

/**
 * The closed set of types a standing rule may cover. RAIL 1.
 *
 * The test is not "is this convenient" but "if Loki got it wrong while I was
 * asleep, what did it cost me?" — and the only acceptable answer is "a row I
 * delete". Everything absent from this set reaches other people, spends money,
 * or runs code, and stays a per-item decision forever:
 *   send_message / send_email — outward, unrecallable
 *   dispatch_prompt          — runs an agent against a repo
 *   import/enrich/merge_person — mutates the people book from parsed input
 *   follow_up / other        — unbounded by construction
 */
export const STANDING_APPROVAL_ELIGIBLE: readonly ActionType[] = [
  ACTION_TYPE.CREATE_EVENT,
  ACTION_TYPE.CREATE_COMMITMENT,
] as const;

const ELIGIBLE = new Set<ActionType>(STANDING_APPROVAL_ELIGIBLE);

export function isStandingApprovalEligible(type: ActionType): boolean {
  return ELIGIBLE.has(type);
}

/**
 * Keep only the eligible types out of whatever is stored. Applied on READ, not
 * only on write: a preference row predating a shrink of the eligible set, or
 * written by a path that skipped validation, must not be able to authorise
 * anything. RAIL 1, enforced at the point of use.
 */
export function sanitizeStandingApprovals(
  stored: readonly string[] | null | undefined,
): ActionType[] {
  if (!stored?.length) return [];
  const seen = new Set<ActionType>();
  for (const raw of stored) {
    const t = String(raw).trim() as ActionType;
    if (ELIGIBLE.has(t)) seen.add(t);
  }
  return STANDING_APPROVAL_ELIGIBLE.filter((t) => seen.has(t));
}

/**
 * What the operator is actually agreeing to, per type — the settings copy.
 *
 * It lives beside the rule instead of in the component so the two cannot drift:
 * a type added to the eligible set with no honest description of its blast
 * radius would be a switch offering power it does not explain, and the reason
 * this set is safe is precisely that each entry's worst case is stated and
 * small. `detail` says what happens when it fires AND what still stops it.
 */
export const STANDING_APPROVAL_OPTIONS: ReadonlyArray<{
  type: ActionType;
  label: string;
  detail: string;
}> = [
  {
    type: ACTION_TYPE.CREATE_EVENT,
    label: "Put appointments in my calendar",
    detail:
      "Booked as you ask for them, with a message here once it's really in. Events with guests still wait for your yes — those send invitations.",
  },
  {
    type: ACTION_TYPE.CREATE_COMMITMENT,
    label: "Record commitments I mention",
    detail:
      "Written to your own commitments list. Nothing leaves Loki. Loki's own suggestions, like check-ins, still wait for your yes.",
  },
] as const;
