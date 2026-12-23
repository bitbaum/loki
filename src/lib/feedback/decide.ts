/**
 * Approve or decline one report — the ONE place, for the page behind the
 * signed link (app/f/[token]), the buttons on Home and the Telegram card.
 *
 * Approve calls implementFeedback (so every rule — who may start a build,
 * which runner, no duplicate run — stays where it is). Decline archives the
 * row with `declined:<reason>` in archive_reason (no new column, no new
 * status). Both are idempotent: first tap wins, the second is told what
 * already happened and by whom.
 */
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { entities, siteFeedback, users } from "@/db/schema";
import type { SiteFeedback } from "@/db/schema";
import { FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { getOrchestrationRunById } from "@/db/queries/orchestration-runs";
import { implementFeedback } from "@/lib/feedback/implement";
import { tellSender } from "@/lib/feedback/sender-updates";
import { declinedReason, parseDeclined, type DeclineReason } from "@/lib/feedback/decision-link";
import { OWNER_TIME_ZONE } from "@/lib/notify/policy";

export type DecideOutcome =
  | { kind: "approved"; label?: string }
  | { kind: "declined" }
  /** Someone (or an earlier tap) already decided it: who and when, for the card. */
  | {
      kind: "already";
      what: "approved" | "declined" | "resolved" | "archived";
      by: string;
      at: string | null;
    }
  | { kind: "missing" }
  | { kind: "refused"; message: string };

/** "14:12" in the owner's zone. */
export function clock(at: Date | string | null | undefined): string | null {
  if (!at) return null;
  const d = typeof at === "string" ? new Date(at) : at;
  if (Number.isNaN(d.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: OWNER_TIME_ZONE,
  }).format(d);
}

async function ownerFirstName(userId: string): Promise<string> {
  const [u] = await db
    .select({ name: users.name })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return u?.name?.trim().split(/\s+/)[0] || "the owner";
}

async function alreadyOutcome(
  row: SiteFeedback,
): Promise<Extract<DecideOutcome, { kind: "already" }>> {
  const by = await ownerFirstName(row.userId);
  const declined = parseDeclined(row.archiveReason);
  if (declined.declined) return { kind: "already", what: "declined", by, at: null };
  if (row.status === FEEDBACK_STATUS.DISPATCHED && row.dispatchedRunId) {
    const run = await getOrchestrationRunById(row.userId, row.dispatchedRunId).catch(() => null);
    return {
      kind: "already",
      what: "approved",
      by,
      at: clock((run as { createdAt?: Date } | null)?.createdAt ?? null),
    };
  }
  return {
    kind: "already",
    what:
      row.status === FEEDBACK_STATUS.RESOLVED
        ? "resolved"
        : row.status === FEEDBACK_STATUS.ARCHIVED
          ? "archived"
          : "approved",
    by,
    at: null,
  };
}

/** The sentence a second tap shows: "Already approved by G, 14:12". */
export function alreadyWords(o: Extract<DecideOutcome, { kind: "already" }>): string {
  return `Already ${o.what} by ${o.by}${o.at ? `, ${o.at}` : ""}`;
}

async function loadFor(ownerUserId: string, feedbackId: string): Promise<SiteFeedback | null> {
  const [row] = await db
    .select()
    .from(siteFeedback)
    .where(and(eq(siteFeedback.id, feedbackId), eq(siteFeedback.userId, ownerUserId)))
    .limit(1);
  return row ?? null;
}

/** The report a link names, for its page to ask about. Reads only. */
export async function readFeedbackForLink(
  ownerUserId: string,
  feedbackId: string,
): Promise<{
  row: SiteFeedback;
  projectName: string;
  /** What was decided before, or null while it still waits. */
  decided: Extract<DecideOutcome, { kind: "already" }> | null;
} | null> {
  const row = await loadFor(ownerUserId, feedbackId);
  if (!row) return null;
  const [project] = await db
    .select({ name: entities.name })
    .from(entities)
    .where(eq(entities.id, row.projectId))
    .limit(1);
  return {
    row,
    projectName: project?.name ?? "",
    decided: row.status === FEEDBACK_STATUS.NEW ? null : await alreadyOutcome(row),
  };
}

export async function approveFeedback(
  ownerUserId: string,
  feedbackId: string,
  opts: { ask?: string } = {},
): Promise<DecideOutcome> {
  const row = await loadFor(ownerUserId, feedbackId);
  if (!row) return { kind: "missing" };
  if (row.status !== FEEDBACK_STATUS.NEW) return alreadyOutcome(row);
  const r = await implementFeedback(ownerUserId, feedbackId, { ask: opts.ask });
  if (r.status === 409 && (r.body as { alreadyRunning?: boolean }).alreadyRunning) {
    const fresh = await loadFor(ownerUserId, feedbackId);
    return fresh ? alreadyOutcome(fresh) : { kind: "missing" };
  }
  if (r.status >= 400) {
    return {
      kind: "refused",
      message: String((r.body as { error?: string }).error ?? "It could not be started."),
    };
  }
  void tellSender(feedbackId, "approved");
  return { kind: "approved", label: (r.body as { workLabel?: string }).workLabel };
}

export async function declineFeedback(
  ownerUserId: string,
  feedbackId: string,
  reason: DeclineReason | null,
): Promise<DecideOutcome> {
  const row = await loadFor(ownerUserId, feedbackId);
  if (!row) return { kind: "missing" };
  // Atomic: only a row still `new` moves, so two taps cannot both win.
  const moved = await db
    .update(siteFeedback)
    .set({ status: FEEDBACK_STATUS.ARCHIVED, archiveReason: declinedReason(reason) })
    .where(
      and(
        eq(siteFeedback.id, feedbackId),
        eq(siteFeedback.userId, ownerUserId),
        eq(siteFeedback.status, FEEDBACK_STATUS.NEW),
      ),
    )
    .returning({ id: siteFeedback.id });
  if (moved.length === 0) {
    const fresh = await loadFor(ownerUserId, feedbackId);
    return fresh ? alreadyOutcome(fresh) : { kind: "missing" };
  }
  void tellSender(feedbackId, "declined");
  return { kind: "declined" };
}

/** The optional reason chip, tapped after a decline. Only a row declined without one. */
export async function setDeclineReason(
  ownerUserId: string,
  feedbackId: string,
  reason: DeclineReason,
): Promise<boolean> {
  const moved = await db
    .update(siteFeedback)
    .set({ archiveReason: declinedReason(reason) })
    .where(
      and(
        eq(siteFeedback.id, feedbackId),
        eq(siteFeedback.userId, ownerUserId),
        eq(siteFeedback.status, FEEDBACK_STATUS.ARCHIVED),
        eq(siteFeedback.archiveReason, declinedReason(null)),
      ),
    )
    .returning({ id: siteFeedback.id });
  return moved.length > 0;
}
