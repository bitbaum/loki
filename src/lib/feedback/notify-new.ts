import { eq } from "drizzle-orm";
import { db } from "@/db";
import { entities } from "@/db/schema";
import type { SiteFeedback } from "@/db/schema";
import { deliverDecision, type DecisionNotice } from "@/lib/notify/decision";
import { feedbackEditUrl, feedbackLinkUrl } from "@/lib/feedback/decision-link";
import { cardWords } from "@/lib/feedback/card-words";
import { logDebug } from "@/db/queries/debug-logs";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import { FEEDBACK_SOURCE, FEEDBACK_STATUS } from "@/lib/constants/statuses";
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";

/** Longest suggestion excerpt a new-feedback notification carries. */
const EXCERPT_MAX_CHARS = 160;

/** Alert type for new feedback — must match config/alert-types.ts. */
const ALERT_TYPE = "new_feedback";

/**
 * Tell the operator a visitor just filed feedback.
 *
 * Ingest was persist-first with "notification later" from day one
 * (docs/architecture/feedback-widget.md) — and "later" never came, so the only
 * way to learn a visitor reported something was to go open the inbox. This is
 * the missing half: fire on the insert choke point in POST /api/feedback,
 * mirroring notifyRunClosed (every configured channel, fire-and-forget, never
 * throws, never slows the ingest response).
 *
 * Only genuine visitor rows announce. AI-review and synthesizer filings arrive
 * in bursts the operator just asked for — announcing each would train them to
 * ignore the channel. Duplicate bumps stay silent too: the row was announced
 * when it was first filed.
 */
/** Rows that announce when filed: a visitor's note and a seat's ask. */
const ANNOUNCED_SOURCES: ReadonlySet<string> = new Set([
  FEEDBACK_SOURCE.VISITOR,
  FEEDBACK_SOURCE.CLIENT,
  FEEDBACK_SOURCE.MEMBER,
]);

/**
 * The decision notice for one report, or null when nobody is waiting on it
 * any more (the retry cron rebuilds it from the row, so a report G already
 * acted on is never announced late).
 */
export async function decisionNoticeFor(
  row: SiteFeedback,
  opts: { requireNew?: boolean } = {},
): Promise<DecisionNotice | null> {
  if (row.source && !ANNOUNCED_SOURCES.has(row.source)) return null;
  if (opts.requireNew && row.status !== FEEDBACK_STATUS.NEW) return null;
  const [project] = await db
    .select({ name: entities.name })
    .from(entities)
    .where(eq(entities.id, row.projectId))
    .limit(1);
  const projectName = project?.name ?? "a project";
  const excerpt =
    row.suggestion.length > EXCERPT_MAX_CHARS
      ? `${row.suggestion.slice(0, EXCERPT_MAX_CHARS)}…`
      : row.suggestion;
  const where = row.page ?? row.url;
  const inboxPath = `/feedback?project=${encodeURIComponent(projectName)}`;
  const large = row.read?.size === "large";
  return {
    feedbackId: row.id,
    source: "feedback",
    category: "people",
    ...cardWords({
      projectName,
      excerpt,
      where,
      handle: row.source === FEEDBACK_SOURCE.CLIENT ? "client" : "visitor",
      meaning: row.read?.meaning ?? null,
      size: row.read?.size ?? null,
      risk: row.read?.risk ?? null,
      people: row.duplicateCount,
    }),
    // Exactly the three buttons (policy MAX_ACTIONS): Approve, Edit, Decline.
    // Large: Approve stays, with its label saying so (the page confirms).
    actions: [
      {
        label: large ? "✅ Approve (large)" : "✅ Approve and build",
        url: feedbackLinkUrl({ feedbackId: row.id, userId: row.userId, verb: "approve" }),
        trusted: true,
      },
      { label: "✏️ Edit", url: feedbackEditUrl(projectName, row.id), trusted: true },
      {
        label: "✕ Decline",
        url: feedbackLinkUrl({ feedbackId: row.id, userId: row.userId, verb: "decline" }),
        trusted: true,
      },
    ],
    key: `feedback:${row.id}`,
    listed: false,
    push: {
      title: `${projectName} · new feedback`,
      body: excerpt,
      url: inboxPath,
      tag: `${PUSH_TAG_PREFIX}feedback-${row.projectId}`,
    },
    emailSubject: `${projectName}: new request, approve in one tap`,
    // For the Home row below.
    ...({ projectName, excerpt, inboxPath } as object),
  };
}

export async function notifyFeedbackReceived(row: SiteFeedback): Promise<void> {
  try {
    const notice = await decisionNoticeFor(row);
    if (!notice) return;
    const { projectName, excerpt, inboxPath } = notice as unknown as {
      projectName: string;
      excerpt: string;
      inboxPath: string;
    };
    await Promise.all([
      deliverDecision(row.userId, notice),
      (async () => {
        await refreshOrInsertActiveAlert({
          userId: row.userId,
          type: ALERT_TYPE,
          severity: "info",
          title: "New feedback needs triage",
          description: `${projectName}: "${excerpt}"`,
          actionUrl: inboxPath,
        });
      })(),
    ]);
  } catch (e) {
    void logDebug({
      source: "feedback/notify-new",
      level: "warn",
      message: `new-feedback notify failed for ${row.id}: ${(e as Error).message}`,
    });
  }
}
