import { NextResponse, type NextRequest } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { getProjectPlan, saveProjectPlan } from "@/db/queries/project-plans";
import {
  addWalkthroughRevision,
  clearWalkthroughRevisions,
  listWalkthroughRevisions,
  undoWalkthroughRevision,
} from "@/db/queries/walkthrough-revisions";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { isDemoUserId } from "@/lib/demo-guard";
import { GROQ_STRONG_MODEL, callGroqText } from "@/lib/groq";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionUserId } from "@/lib/session";
import { loadPrdPage } from "@/lib/prd/load";
import { githubRepoPath } from "@/lib/register/repo-records";
import {
  BRIEF_MAX,
  BRIEF_MIN,
  DRAFT_SYSTEM,
  IDEA_SLUG,
  draftUser,
  ideaRepoPath,
  parseDraft,
} from "@/lib/walkthrough/draft";
import { loadWalkthrough, withKeptChanges, type WalkthroughLoad } from "@/lib/walkthrough/load";
import { WalkthroughSchema } from "@/lib/walkthrough/model";
import { changedParts } from "@/lib/walkthrough/model";
import {
  COMMENT_MAX,
  REVISE_SYSTEM,
  keepToScreen,
  parseRevision,
  reviseUser,
  targetBlock,
} from "@/lib/walkthrough/revise";
import { aiShareSpent } from "@/lib/ai-budget/payer";

/**
 * /api/v1/projects/:id/walkthrough — a project's walkthrough: what a person
 * comes to do, shown as screens before it is built (src/lib/walkthrough).
 *
 * GET    ?slug=            the walkthrough with this account's kept changes.
 * POST   {slug,pathId,comment}  a comment becomes a revised path, kept at once.
 * DELETE {slug,pathId}     undo the newest change to that path.
 * PUT    {brief}           a project with no repository: draw its plan from
 *                          what the person wrote, and keep it in Loki.
 *
 * Auth: the browser's cookie session; the project is read as this account, so
 * one the account is not on answers 404. Changes are this account's own layer
 * and never write to the repository. A read-only member may read, not change.
 */
const SLUG = z.string().regex(/^[\w.-]{1,80}$/);
const PATH_ID = z.string().regex(/^[a-z0-9][a-z0-9-]{1,40}$/);
const CommentBody = z.object({
  slug: SLUG,
  pathId: PATH_ID,
  comment: z.string().trim().min(2).max(COMMENT_MAX),
  /** The one part of a screen the comment is about, when the person pointed at one. */
  target: z
    .object({ screen: z.enum(["phone", "desktop"]), block: z.number().int().min(0).max(11) })
    .optional(),
});
const UndoBody = z.object({ slug: SLUG, pathId: PATH_ID });

/** Comments an account may send in an hour: each one is a model call. */
const COMMENTS_PER_HOUR = 40;

export type WalkthroughResponse = { ok: true; walkthrough: WalkthroughLoad };

async function open(params: Promise<{ id: string }>) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  const name = dossier.userProject?.name ?? dossier.detail.project.name;
  // No repository: the plan is the one drawn from the person's own words and
  // kept in Loki, or the offer to draw it. Comments and Undo work the same.
  if (!githubRepoPath(gitUrl)) {
    const repoPath = ideaRepoPath(id);
    const load = async (): Promise<WalkthroughLoad> => {
      const plan = await getProjectPlan({ userId, projectId: id }).catch(() => null);
      const drawn = plan ? WalkthroughSchema.safeParse(plan.walkthrough) : null;
      if (!drawn?.success)
        return {
          state: "no-repo",
          draw: { name, brief: plan?.brief ?? dossier.detail.project.description ?? "" },
        };
      const kept = await listWalkthroughRevisions({ userId, repoPath, slug: IDEA_SLUG });
      return {
        state: "ok",
        repoPath,
        slug: IDEA_SLUG,
        slugs: [IDEA_SLUG],
        ...withKeptChanges(drawn.data, kept),
        from: {},
        undrawn: [],
      };
    };
    return { userId, readonly: dossier.readonly, load, idea: { projectId: id, name } };
  }
  const load = (slug?: string) =>
    loadWalkthrough({
      gitUrl,
      viewerId: userId,
      slug,
      kept: (repoPath, s) => listWalkthroughRevisions({ userId, repoPath, slug: s }),
      // The same items, read the same way, as the PRD page shows (R955). Sessions
      // are not passed: a piece is "being built" once a pull request names its item.
      items: async (s) => {
        const prd = await loadPrdPage({ gitUrl, viewerId: userId, slug: s });
        if (prd.state !== "ready") return null;
        return prd.data.phases.flatMap((ph) =>
          ph.items.map((i) => ({ id: i.id, title: i.title, status: i.status, reason: i.reason })),
        );
      },
    });
  return { userId, readonly: dossier.readonly, load, idea: null };
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  const slug = SLUG.safeParse(new URL(req.url).searchParams.get("slug") ?? undefined);
  return jsonOk({ walkthrough: await ctx.load(slug.success ? slug.data : undefined) });
}

async function openForChange(params: Promise<{ id: string }>) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  if (ctx.readonly || (await isDemoUserId(ctx.userId)))
    return jsonError("You can read this walkthrough, not change it.", 403, { code: "readonly" });
  return ctx;
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await openForChange(params);
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJsonBody(req, CommentBody);
  if (body instanceof NextResponse) return body;

  const loaded = await ctx.load(body.slug);
  if (loaded.state !== "ok") return jsonError("Not found", 404, { code: "not-found" });
  const was = loaded.walkthrough.paths.find((p) => p.id === body.pathId);
  if (!was) return jsonError("Not found", 404, { code: "not-found" });

  // A part that is not there (the screen changed since the page loaded) is
  // treated as a comment on the whole path, not refused.
  const target = body.target && targetBlock(was, body.target) ? body.target : undefined;

  if (!checkRateLimit(`walkthrough:${ctx.userId}`, COMMENTS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many comments in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });

  // The strong model, and a second try: measured against the live key on
  // 15 Dec 2026, the fast model returned a path that was not valid data for the
  // same comment twice running, and the strong one was right three times of
  // three, in about a second and a half.
  let revision: ReturnType<typeof parseRevision> = { ok: false, reason: "No answer." };
  for (let attempt = 0; attempt < 2 && !revision.ok; attempt++) {
    let answer: string;
    try {
      answer = await callGroqText(reviseUser(was, body.comment, target), {
        feature: "walkthrough-revise",
        payer: { userId: ctx.userId },
        systemPrompt: REVISE_SYSTEM,
        model: GROQ_STRONG_MODEL,
        maxTokens: 3000,
        temperature: attempt === 0 ? 0.2 : 0.4,
        timeoutMs: 30_000,
      });
    } catch (e) {
      const spent = aiShareSpent(e);
      if (spent) return jsonError(spent, 429, { code: "share-spent" });
      return jsonError("No AI answered just now. Your comment is not lost: send it again.", 503, {
        code: "no-model",
      });
    }
    revision = parseRevision(answer, was);
  }
  if (!revision.ok)
    return jsonError(
      `The change could not be drawn. ${revision.reason} Try saying it another way.`,
      422,
      { code: "unusable-answer" },
    );
  const next = target ? keepToScreen(was, revision.path, target.screen) : revision.path;
  const changed = changedParts(was, next);
  // Nothing changed: say so, and keep nothing.
  if (changed.length === 0) return jsonOk({ path: was, changed, kept: false });

  await addWalkthroughRevision({
    userId: ctx.userId,
    repoPath: loaded.repoPath,
    slug: loaded.slug,
    pathId: was.id,
    comment: body.comment,
    path: next,
  });
  return jsonOk({ path: next, changed, kept: true });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await openForChange(params);
  if (ctx instanceof NextResponse) return ctx;
  const body = await readJsonBody(req, UndoBody);
  if (body instanceof NextResponse) return body;
  const loaded = await ctx.load(body.slug);
  if (loaded.state !== "ok") return jsonError("Not found", 404, { code: "not-found" });
  await undoWalkthroughRevision({
    userId: ctx.userId,
    repoPath: loaded.repoPath,
    slug: loaded.slug,
    pathId: body.pathId,
  });
  const after = await ctx.load(body.slug);
  return jsonOk({ walkthrough: after });
}

const DrawBody = z.object({ brief: z.string().trim().min(BRIEF_MIN).max(BRIEF_MAX) });
/** Plans an account may have drawn in an hour: each is a long model call. */
const DRAWS_PER_HOUR = 8;

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await openForChange(params);
  if (ctx instanceof NextResponse) return ctx;
  // A project with a repository keeps its plan beside its PRD, written by an agent.
  if (!ctx.idea) return jsonError("This project's plan is a file in its repository.", 409);
  const body = await readJsonBody(req, DrawBody);
  if (body instanceof NextResponse) return body;
  if (!checkRateLimit(`walkthrough-draw:${ctx.userId}`, DRAWS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many plans in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });

  let draft: ReturnType<typeof parseDraft> = { ok: false, reason: "No answer." };
  for (let attempt = 0; attempt < 2 && !draft.ok; attempt++) {
    let answer: string;
    try {
      answer = await callGroqText(draftUser(ctx.idea.name, body.brief), {
        feature: "walkthrough-draw",
        payer: { userId: ctx.userId },
        systemPrompt: DRAFT_SYSTEM,
        model: GROQ_STRONG_MODEL,
        maxTokens: 6000,
        temperature: attempt === 0 ? 0.3 : 0.5,
        timeoutMs: 60_000,
      });
    } catch (e) {
      const spent = aiShareSpent(e);
      if (spent) return jsonError(spent, 429, { code: "share-spent" });
      return jsonError("No AI answered just now. Your words are not lost: send them again.", 503, {
        code: "no-model",
      });
    }
    draft = parseDraft(answer);
  }
  if (!draft.ok)
    return jsonError(
      `The plan could not be drawn. ${draft.reason} Try saying it another way.`,
      422,
      {
        code: "unusable-answer",
      },
    );
  await saveProjectPlan({
    userId: ctx.userId,
    projectId: ctx.idea.projectId,
    brief: body.brief,
    walkthrough: draft.walkthrough,
  });
  await clearWalkthroughRevisions({
    userId: ctx.userId,
    repoPath: ideaRepoPath(ctx.idea.projectId),
    slug: IDEA_SLUG,
  });
  return jsonOk({ walkthrough: await ctx.load() });
}
