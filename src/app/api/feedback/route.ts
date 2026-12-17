import { classifyKind } from "@/lib/feedback/ingest-kind";
import { judgeIngest, NOTICES_PER_HOUR, spamReason } from "@/lib/feedback/spam-guard";
import { FeedbackAttachmentsSchema } from "@/lib/feedback/attachment-schema";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { RATE_LIMIT_WINDOW_SHORT_MS, RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import {
  FEEDBACK_SCOPE_VALUES,
  FEEDBACK_SELF_ASSERTED_SOURCES,
  FEEDBACK_SOURCE,
  FEEDBACK_STATUS,
  WIDGET_TOKEN_STATUS,
} from "@/lib/constants/statuses";
import { getWidgetTokenByToken } from "@/db/queries/widget-tokens";
import {
  bumpDuplicateFeedback,
  bumpNearDuplicateFeedback,
  insertSiteFeedback,
  bumpDuplicateFeedbackByNotice,
} from "@/db/queries/site-feedback";
import { feedbackContentHash } from "@/lib/feedback/content-hash";
import { notifyFeedbackReceived } from "@/lib/feedback/notify-new";
import { feedbackClaimPath } from "@/lib/feedback/claim-token";
import { appUrl } from "@/lib/email";
import { watchFixPath } from "@/lib/feedback/tour-token";
import { passHolder, passMember } from "@/lib/feedback/pass-holder";
import { verifyAgentPass } from "@/lib/feedback/agent-pass";
import { mailReceiptToVisitor } from "@/lib/feedback/receipt-mail";
import { askInLoki } from "@/lib/feedback/ask-in-loki";
import { startOwnerBuild } from "@/lib/feedback/owner-build";
import { isWidgetOriginAllowed } from "@/lib/widget/origin";

/**
 * Public ingest for the embeddable feedback widget (docs/architecture/
 * feedback-widget.md). Cross-origin POST from customer sites, so this route:
 *   • is excluded from the auth middleware in proxy.ts
 *   • answers CORS preflight (JSON POST always triggers one)
 *   • authenticates via the write-only fcw_* widget token in the body
 *
 * ACAO is `*` — the token grants submit-only capability and no cookies are
 * involved, so origin secrecy buys nothing. The per-token `origins` allowlist
 * is enforced server-side against the Origin header instead.
 */

/** What the owner hears when a note is saved, not built: where it waits and
 *  how to start it — with their other saved notes, in one tap (2026-10-18). */
const SAVED_NOTE_SAY =
  "It waits with your other saved notes — build them all from the Watching line on your site, or in Loki.";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
} as const;

function corsError(message: string, status: number): NextResponse {
  return NextResponse.json({ error: message }, { status, headers: CORS_HEADERS });
}

const FeedbackBody = z.object({
  token: z.string().startsWith("fcw_").max(100),
  suggestion: z.string().trim().min(1).max(2000),
  /** Owner review notes are saved; only an explicit fix request starts work. */
  intent: z.enum(["note", "fix"]).optional(),
  contact: z.string().max(200).optional(),
  /** Honeypot: a field a person never sees (lib/feedback/spam-guard.ts). */
  website: z.string().max(200).optional(),
  /** Milliseconds the form was open before it was sent. */
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
  page: z.string().max(300).optional(),
  url: z.string().max(1000).optional(),
  pageTitle: z.string().max(300).optional(),
  scope: z.enum(FEEDBACK_SCOPE_VALUES).optional(),
  // Who filed it, as the sender CLAIMS. Ignored: a visitor holding the page's
  // public token could claim "ai_review" and skip the owner's notification.
  // Loki's reviewer proves itself with `agentPass`; still accepted so a run
  // started before the pass existed does not get a 400.
  source: z.enum(FEEDBACK_SELF_ASSERTED_SOURCES).optional(),
  /** Loki's reviewer or synthesizer, proven (feedback/agent-pass.ts). */
  agentPass: z.string().max(300).optional(),
  /** A project member's pass (feedback/member-pass.ts): the note is theirs. */
  memberPass: z.string().max(300).optional(),
  /** The owner's signed pass (feedback/owner-pass.ts), which the widget picked
   *  up from Loki's "Open your site" link. Verified below, never trusted. */
  ownerPass: z.string().max(300).optional(),
  /** Watch's remark signature behind an owner's "Fix this" (widget/watch-trail.ts).
   *  Honoured only with a valid pass: it keys the owner's own findings to
   *  their fixes and is nothing a visitor may set. */
  noticeKey: z.string().max(300).optional(),
  ...FeedbackAttachmentsSchema,
});

export function OPTIONS(req: NextRequest) {
  // Reflect whatever headers the browser asks for: customer sites monkey-patch
  // window.fetch and stamp extra headers (e.g. a csrf header) onto EVERY POST,
  // including the widget's cross-origin one — a hardcoded allowlist fails their
  // preflight and silently kills ingest. Header names are not a security
  // boundary here; the Origin allowlist check in POST is.
  const requested = req.headers.get("access-control-request-headers");
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS,
      ...(requested ? { "Access-Control-Allow-Headers": requested } : {}),
    },
  });
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`feedback:ip:${ip}`, 10, RATE_LIMIT_WINDOW_SHORT_MS)) {
    return corsError("Too many submissions, try again later", 429);
  }

  const raw = await req.json().catch(() => null);
  const parsed = FeedbackBody.safeParse(raw);
  if (!parsed.success) return corsError("Invalid submission", 400);
  const data = parsed.data;

  const token = await getWidgetTokenByToken(data.token);
  if (!token) return corsError("Unknown or revoked widget token", 403);

  // Pause has to mean pause. The boot call stops the widget RENDERING, but the
  // token is public and sits in the customer's page source, so a paused project
  // was still accepting POSTs from anyone who kept a copy — and the operator,
  // seeing no widget on the site, had no reason to think otherwise. The UI
  // offers Pause as the way to stop collecting; make the ingest agree with it.
  if (token.status !== WIDGET_TOKEN_STATUS.ACTIVE) {
    return corsError("Feedback is paused for this site", 403);
  }

  // Server-side origin allowlist (empty/null = any origin).
  const origin = req.headers.get("origin");
  if (
    !(await isWidgetOriginAllowed({
      tokenOrigins: token.origins,
      origin,
      allowMissingOrigin: false,
      project: token,
    }))
  ) {
    return corsError("Origin not allowed for this widget", 403);
  }

  // Second-tier cap per token: one hostile page can't flood a project's inbox
  // from many IPs without tripping this.
  if (!checkRateLimit(`feedback:token:${token.id}`, 200, RATE_LIMIT_WINDOW_LONG_MS)) {
    return corsError("Too many submissions, try again later", 429);
  }

  // Honeypot, timing, empty / link-only text (lib/feedback/spam-guard.ts).
  const verdict = judgeIngest({
    text: data.suggestion,
    honeypot: data.website,
    elapsedMs: data.elapsedMs,
  });
  if (verdict.kind === "refuse") return corsError("Please write what you would like changed.", 400);

  // A note proven by the owner's pass: same project, issued to its owner
  // (lib/feedback/pass-holder.ts). Anything else is a visitor or a seat, and
  // waits for the owner.
  const holder = passHolder(data.ownerPass, token);
  const fromOwner = holder !== null;

  // A project member writing on the site (their own "Open the site" link in
  // Loki): the note is theirs, filed by the same rules as asking on their
  // project page — a suggestion the owner decides on.
  const member = fromOwner ? null : await passMember(data.memberPass, token.projectId);
  if (member) {
    const asked = await askInLoki({
      userId: member.userId,
      projectId: token.projectId,
      text: data.suggestion,
      fromSite: {
        contentHash: feedbackContentHash(data.suggestion, data.page ?? null, data),
        fields: {
          tokenId: token.id,
          page: data.page ?? null,
          url: data.url ?? null,
          pageTitle: data.pageTitle ?? null,
          scope: data.scope ?? null,
          captureContext: data.context ?? null,
          contact: data.contact ?? null,
          screenshots: data.screenshots ?? null,
          selectedElements: data.selectedElements ?? null,
          moments: data.moments?.length ? data.moments : null,
          userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
        },
      },
    });
    if (!asked.ok) return corsError(asked.error, asked.status);
    return NextResponse.json(
      {
        ok: true,
        member: true,
        building: asked.building,
        say: asked.say,
        followUrl: `${appUrl()}${asked.followPath}`,
      },
      { headers: CORS_HEADERS },
    );
  }

  // Dedupe at ingest: the same complaint filed again bumps the existing open
  // row's duplicate_count instead of creating a new row — volume signal kept,
  // inbox noise dropped. Idempotent for the visitor (they still see success).
  const contentHash = feedbackContentHash(data.suggestion, data.page ?? null, data);
  // A Watch finding is keyed by what it IS, not by the words this filing
  // carries (the watched steps differ every time): the owner pressing "Fix
  // this" on a finding already being fixed lands on that row.
  const noticeKey = fromOwner && data.noticeKey ? data.noticeKey : null;
  const spam = verdict.kind === "spam" ? verdict.why : null;
  const bumped =
    (noticeKey ? await bumpDuplicateFeedbackByNotice(token.projectId, noticeKey) : null) ??
    (await bumpDuplicateFeedback(token.projectId, contentHash)) ??
    // Not the same words, but the same ask on the same page: follow that one.
    (fromOwner || spam || verdict.kind !== "ok"
      ? null
      : await bumpNearDuplicateFeedback(token.projectId, data.page ?? null, data.suggestion));
  if (bumped) {
    // The owner saying the same thing again means "do it": a failed attempt
    // starts again, one already running answers "already on it". Answering as
    // a visitor here also made the widget drop a perfectly good pass.
    if (fromOwner && data.intent !== "note") {
      const build = await startOwnerBuild(token.userId, token.projectId, bumped);
      // The same link the first filing got: a receipt without one was the
      // one place "On it" dead-ended.
      const followUrl = `${appUrl()}${watchFixPath(bumped)}`;
      return NextResponse.json(
        { ok: true, owner: true, duplicateOf: bumped, ...build, followUrl },
        { headers: CORS_HEADERS },
      );
    }
    if (fromOwner)
      return NextResponse.json(
        {
          ok: true,
          owner: true,
          savedOnly: true,
          duplicateOf: bumped,
          buildNote: SAVED_NOTE_SAY,
          followUrl: `${appUrl()}/projects/${token.projectId}#feedback`,
        },
        { headers: CORS_HEADERS },
      );
    return NextResponse.json(
      { ok: true, duplicateOf: bumped, claimUrl: `${appUrl()}${feedbackClaimPath(bumped)}` },
      { headers: CORS_HEADERS },
    );
  }

  // A bot's row is kept (persist first) but filed away and never announced.
  const created = await insertSiteFeedback({
    ...(spam ? { status: FEEDBACK_STATUS.ARCHIVED, archiveReason: spamReason(spam) } : {}),
    projectId: token.projectId,
    userId: token.userId,
    tokenId: token.id,
    suggestion: data.suggestion,
    requiresReview: data.intent === "note",
    captureContext: data.context ?? null,
    contact: data.contact ?? null,
    page: data.page ?? null,
    url: data.url ?? null,
    pageTitle: data.pageTitle ?? null,
    scope: data.scope ?? null,
    source: fromOwner
      ? FEEDBACK_SOURCE.OWNER
      : (verifyAgentPass(data.agentPass, token.projectId) ?? FEEDBACK_SOURCE.VISITOR),
    // Who asked, when the pass says. A visitor becomes known only by claiming.
    reporterUserId: holder?.userId ?? null,
    contentHash,
    noticeKey,
    screenshots: data.screenshots ?? null,
    selectedElements: data.selectedElements ?? null,
    moments: data.moments?.length ? data.moments : null,
    userAgent: req.headers.get("user-agent")?.slice(0, 300) ?? null,
  });
  if (!created) return corsError("Could not store feedback, try again later", 500);

  // Persist-first, announce second (the doc's "optional notification later",
  // finally): fire-and-forget so a notify hiccup can never fail the ingest.
  // Duplicate bumps above stay silent — the row announced when first filed.
  // Spam never pings; a flood from one address announces five times an hour,
  // then lands on Home quietly.
  // A question is listed quietly: no card, no push.
  const announce =
    !spam &&
    classifyKind(data.suggestion) === "change" &&
    checkRateLimit(`feedback:notice:${ip}:${token.id}`, NOTICES_PER_HOUR, 3_600_000);
  if (announce) void notifyFeedbackReceived(created);
  // Left their email: the link back to it, in their inbox (no account).
  if (!fromOwner && !spam) void mailReceiptToVisitor(created);

  // The owner said what to change; saying it IS the decision. Start the fix
  // now, through the same path as the Implement button, and tell the widget
  // how it went so the owner is never left guessing. A refusal is reported,
  // not hidden: the note is stored either way and waits in the inbox.
  if (fromOwner && data.intent !== "note") {
    const build = await startOwnerBuild(token.userId, token.projectId, created.id);
    // The receipt in the widget links to this fix in Loki, so "On it" is never
    // a dead end: the owner follows the build to live from the same thread.
    const followUrl = `${appUrl()}${watchFixPath(created.id)}`;
    return NextResponse.json(
      { ok: true, owner: true, ...build, followUrl },
      { headers: CORS_HEADERS },
    );
  }

  if (fromOwner)
    return NextResponse.json(
      {
        ok: true,
        owner: true,
        savedOnly: true,
        buildNote: SAVED_NOTE_SAY,
        followUrl: `${appUrl()}/projects/${token.projectId}#feedback`,
      },
      { headers: CORS_HEADERS },
    );
  return NextResponse.json(
    { ok: true, claimUrl: `${appUrl()}${feedbackClaimPath(created.id)}` },
    { headers: CORS_HEADERS },
  );
}
