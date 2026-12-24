import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { HTTP_TIMEOUT_LONG_MS, RATE_LIMIT_WINDOW_SHORT_MS } from "@/lib/constants/time";
import { FEEDBACK_SOURCE } from "@/lib/constants/statuses";
import {
  bumpDuplicateFeedback,
  getFeedbackForTour,
  insertSiteFeedback,
} from "@/db/queries/site-feedback";
import { getOrchestrationRunById } from "@/db/queries/orchestration-runs";
import { callTextDetailed } from "@/lib/groq";
import { stripReasoning } from "@/lib/agent/llm";
import { checkAiBudget, recordAiSpend } from "@/lib/ai-budget/gate";
import { createHash } from "node:crypto";
import {
  createShareToken,
  sharedWatchPath,
  verifyTourToken,
  type TourAudience,
} from "@/lib/feedback/tour-token";
import { firstSentence } from "@/lib/feedback/fix-shipping";
import { startOwnerBuild } from "@/lib/feedback/owner-build";
import { notifyFeedbackReceived } from "@/lib/feedback/notify-new";
import {
  buildTourBeats,
  fallbackTourSteps,
  parseTourSteps,
  followUpSuggestion,
  tourOutro,
  tourPrompt,
  tourSystemPrompt,
  type TourInput,
} from "@/lib/feedback/tour-plan";
import { feedbackContentHash } from "@/lib/feedback/content-hash";
import type { FixShipping } from "@/lib/feedback/fix-shipping";
import { tidyFixNote } from "@/lib/feedback/fix-note";
import { appUrl } from "@/lib/email";
import { buildPageHref } from "@/config/build-paths";
import { screenshotDataUrls } from "@/lib/feedback/screenshots";
import { PALETTE } from "@/lib/palette";
import { TOUR_OUTLINE_MAX, type TourOutlineItem, type TourStep } from "../../../../../widget/tour";

/**
 * "Watch the fix" (widget/tour.ts): the walkthrough script for one shipped
 * feedback item, planned against an outline the owner's own browser read from
 * the live page — and, when a step could not be shown, the report of it.
 *
 * Public + CORS like the rest of the widget API, but it answers only to a
 * signed tour token (lib/feedback/tour-token.ts), which Loki mints for the
 * signed-in owner. Planning is charged to the project owner's AI budget and
 * falls back to a word-overlap script when no model is available — the
 * walkthrough never depends on a vendor being up.
 */

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
} as const;

const TourBody = z.object({
  t: z.string().min(10).max(300),
  path: z.string().max(500).optional(),
  outline: z
    .array(
      z.object({
        i: z.number().int().min(0).max(TOUR_OUTLINE_MAX),
        tag: z.string().max(20),
        text: z.string().max(200),
        id: z.string().max(60).optional(),
      }),
    )
    .max(TOUR_OUTLINE_MAX)
    .optional(),
  problem: z
    .object({
      step: z.number().int().min(0).max(20),
      say: z.string().max(300),
      reason: z.string().max(120),
      path: z.string().max(500).optional(),
    })
    .optional(),
  /** "Not quite" on the last card: what is still wrong, and the preview they tried. */
  followUp: z
    .object({
      text: z.string().trim().min(3).max(1000),
      preview: z.string().max(300).optional(),
      path: z.string().max(500).optional(),
    })
    .optional(),
});

function corsJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export function OPTIONS(req: NextRequest) {
  const requested = req.headers.get("access-control-request-headers");
  return new NextResponse(null, {
    status: 204,
    headers: {
      ...CORS_HEADERS,
      ...(requested ? { "Access-Control-Allow-Headers": requested } : {}),
    },
  });
}

/**
 * A planned script, kept per fix, audience and page outline: everyone opening
 * the same shared link sees the same walkthrough, and a link passed around
 * does not spend the owner's AI budget once per viewer. In-process is enough —
 * one Loki process serves the widget, and a restart only costs a re-plan.
 */
const PLANNED_TTL_MS = 6 * 60 * 60 * 1000;
const PLANNED_MAX = 300;
const planned = new Map<string, { steps: TourStep[]; at: number }>();

function plannedKey(feedbackId: string, audience: string, outline: TourOutlineItem[]): string {
  const shape = createHash("sha256").update(JSON.stringify(outline)).digest("base64url");
  return `${feedbackId}|${audience}|${shape}`;
}

function rememberPlan(key: string, steps: TourStep[]): void {
  planned.delete(key);
  planned.set(key, { steps, at: Date.now() });
  if (planned.size > PLANNED_MAX) planned.delete(planned.keys().next().value as string);
}

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  if (!checkRateLimit(`widget-tour:ip:${ip}`, 20, RATE_LIMIT_WINDOW_SHORT_MS)) {
    return corsJson({ error: "Too many walkthroughs at once — try again in a few minutes" }, 429);
  }
  const parsed = TourBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return corsJson({ error: "Invalid walkthrough request" }, 400);
  const data = parsed.data;

  const ticket = verifyTourToken(data.t);
  if (!ticket) return corsJson({ error: "This walkthrough link has expired" }, 403);
  const { feedbackId, audience } = ticket;
  const row = await getFeedbackForTour(feedbackId);
  if (!row) return corsJson({ error: "Feedback not found" }, 404);
  const f = row.feedback;

  const run = f.dispatchedRunId ? await getOrchestrationRunById(f.userId, f.dispatchedRunId) : null;
  const fix = (run?.payload as { fix?: FixShipping } | null)?.fix ?? null;
  const didLine = firstSentence((run?.summary as { done?: string } | null)?.done);
  const note = fix?.pr?.note ? tidyFixNote(fix.pr.note) : null;

  if (data.followUp) {
    // A shared link shows the change; it does not file work in the owner's name.
    if (audience === "viewer") return corsJson({ error: "Only the owner can send this" }, 403);
    if (!checkRateLimit(`widget-tour:followup:${feedbackId}`, 6, RATE_LIMIT_WINDOW_SHORT_MS)) {
      return corsJson({ error: "That's several in a row — give it a few minutes" }, 429);
    }
    const page = data.followUp.path ?? f.page ?? null;
    const suggestion = followUpSuggestion({
      text: data.followUp.text,
      original: f.suggestion,
      preview: data.followUp.preview ?? null,
    });
    const contentHash = feedbackContentHash(suggestion, page);
    let id = await bumpDuplicateFeedback(f.projectId, contentHash);
    if (!id) {
      const created = await insertSiteFeedback({
        projectId: f.projectId,
        userId: f.userId,
        tokenId: f.tokenId,
        suggestion,
        page,
        url: f.url,
        pageTitle: f.pageTitle,
        scope: "page",
        source: audience === "owner" ? FEEDBACK_SOURCE.OWNER : FEEDBACK_SOURCE.VISITOR,
        contentHash,
      });
      if (!created) return corsJson({ error: "Could not save it — try again" }, 500);
      // A reporter's word reaches the owner like any report (the owner's own
      // note is announced by the build it starts).
      void notifyFeedbackReceived(created);
      id = created.id;
    }
    // The owner saying what is still wrong IS the decision, as on Report with
    // an owner pass; the reporter's words go to the owner's inbox.
    if (audience === "owner") {
      const build = await startOwnerBuild(f.userId, f.projectId, id);
      return corsJson({ ok: true, ...build });
    }
    return corsJson({ ok: true, building: false });
  }

  if (data.problem) {
    // The walkthrough could not show part of the fix — the first live check
    // that it is really there failed. File it where every other finding
    // lands, so it reaches the owner and can be implemented like any report.
    if (!checkRateLimit(`widget-tour:problem:${feedbackId}`, 5, RATE_LIMIT_WINDOW_SHORT_MS)) {
      return corsJson({ ok: true });
    }
    const page = data.problem.path ?? f.page ?? null;
    const suggestion = [
      `The walkthrough of a shipped fix could not show this step: “${data.problem.say}” (${data.problem.reason}).`,
      `The fix was for: “${f.suggestion.slice(0, 400)}”.`,
      "Check the change is really live on this page, and fix it if not.",
    ].join(" ");
    const contentHash = feedbackContentHash(suggestion, page);
    const bumped = await bumpDuplicateFeedback(f.projectId, contentHash);
    if (!bumped) {
      await insertSiteFeedback({
        projectId: f.projectId,
        userId: f.userId,
        tokenId: f.tokenId,
        suggestion,
        page,
        url: f.url,
        pageTitle: f.pageTitle,
        scope: "page",
        source: FEEDBACK_SOURCE.AI_REVIEW,
        contentHash,
      });
    }
    return corsJson({ ok: true });
  }

  const outline = data.outline ?? [];
  const input: TourInput = {
    suggestion: f.suggestion,
    didLine,
    prTitle: fix?.pr?.title ?? null,
    selectors: (f.selectedElements ?? []).map((el) => el.selector).filter(Boolean),
    outline,
    note,
    audience,
  };

  const key = plannedKey(feedbackId, audience, outline);
  const kept = planned.get(key);
  let steps: TourStep[] = kept && Date.now() - kept.at < PLANNED_TTL_MS ? kept.steps : [];
  // Behind the scenes: nothing on the page changed, so there is nothing to
  // point at — no model call, no guessed step; the story tells it.
  const behind = note?.shows === "behind";
  // The reporter's own picked element is the most reliable anchor; a model is
  // only needed to find the change when nobody pointed at it.
  if (!behind && steps.length === 0 && input.selectors.length === 0 && outline.length > 0) {
    const budget = await checkAiBudget(f.userId).catch(() => ({ allowed: false }));
    if (budget.allowed) {
      try {
        const answered = await callTextDetailed(tourPrompt(input), {
          feature: "widget-tour",
          payer: "caller-books",
          systemPrompt: tourSystemPrompt(audience),
          maxTokens: 1400,
          temperature: 0.2,
          timeoutMs: HTTP_TIMEOUT_LONG_MS,
        });
        void recordAiSpend(f.userId, answered.tokens);
        steps = parseTourSteps(stripReasoning(answered.text), outline.length);
        if (steps.length > 0) rememberPlan(key, steps);
      } catch (e) {
        console.warn("[widget-tour] model unavailable:", e instanceof Error ? e.message : e);
      }
    }
  }
  if (!behind && steps.length === 0) steps = fallbackTourSteps(input);

  const asked = f.suggestion.replace(/\s+/g, " ").trim();
  const short = asked.length > 140 ? `${asked.slice(0, 139)}…` : asked;
  // The reporter's own first screenshot is the closest thing to "before" —
  // but it shows THEIR screen, so it never goes to someone the link was shared with.
  const before =
    audience === "viewer"
      ? null
      : ((await screenshotDataUrls(f).catch(() => [] as string[])).find((src) =>
          /^data:image\/(png|jpeg|webp);base64,/.test(src),
        ) ?? null);
  const end = endCard(audience, f.projectId, req.headers.get("origin"));
  return corsJson({
    ok: true,
    theme: PALETTE.widget,
    themes: PALETTE.widgetThemes,
    title: audience === "reporter" ? "Your fix" : "Watch the fix",
    intro:
      audience === "viewer"
        ? "A change was just made to this site. Here it is, live."
        : `You asked: “${short}” — let me show you what changed.`,
    steps,
    beats: buildTourBeats({ audience, asked, note, didLine, steps, before }),
    outro: tourOutro(audience),
    ...end,
    // The pull request is the maintainer's business (reporter-view.ts).
    prUrl: audience === "owner" ? (fix?.pr?.url ?? null) : null,
    // The owner shares the walkthrough; whoever it was shared with may pass it on.
    shareUrl:
      audience === "reporter"
        ? null
        : `${appUrl()}${sharedWatchPath(createShareToken(feedbackId))}`,
    // "Not quite" (and its preview) for the people the fix was for; a shared
    // link only shows the change.
    followUp: audience === "viewer" ? null : audience,
  });
}

/** Where the end card's main button goes, per audience: the owner to confirm
 *  in their inbox, the reporter to their own list, a viewer to Loki itself. */
function endCard(
  audience: TourAudience,
  projectId: string,
  /** The site the tour ran on — /build names it, so "get this" has a this. */
  from: string | null,
): { lokiHref: string; lokiLabel: string | null } {
  if (audience === "reporter")
    return { lokiHref: `${appUrl()}/inbox/sent`, lokiLabel: "Back to my feedback" };
  // A stranger who just watched a change land used to be sent to a bare
  // homepage. /build is the invitation: the three ways to get one of their own.
  if (audience === "viewer")
    return { lokiHref: buildPageHref(appUrl(), from), lokiLabel: "Get this for your site" };
  return {
    lokiHref: `${appUrl()}/inbox/reports?project=${encodeURIComponent(projectId)}`,
    lokiLabel: null,
  };
}
