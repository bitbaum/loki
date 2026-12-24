import { NextResponse, type NextRequest } from "next/server";
import { insertLiveCheck, listLiveChecks } from "@/db/queries/live-checks";
import { listPrdItemRevisions } from "@/db/queries/prd-item-revisions";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { isDemoUserId } from "@/lib/demo-guard";
import { liveSteps } from "@/lib/live-check/rules";
import { runLiveCheck } from "@/lib/live-check/run";
import { buildReaderFor } from "@/lib/prd/build-evidence";
import { loadPrdPage } from "@/lib/prd/load";
import { checkRateLimit } from "@/lib/rate-limit";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SLUG = z.string().regex(/^[\w.-]{1,150}$/);
const LOOKS_PER_HOUR = 20;
const Body = z
  .object({
    slug: SLUG,
    item: z.string().regex(/^[A-Z]{1,3}\d{1,4}(\.\d{1,3})?[a-z]?$/),
    /** "look": Loki's browser. Else what the person saw when they tried it. */
    verdict: z.enum(["look", "works", "broken"]),
    words: z.string().trim().max(1000).optional(),
  })
  .refine((b) => b.verdict !== "broken" || Boolean(b.words), { message: "Say what is wrong." });

async function open(params: Promise<{ id: string }>) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  return dossier ? { userId, id, dossier } : jsonError("Not found", 404, { code: "not-found" });
}

/** GET ?slug=: what was seen on the live site, per item, newest first. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  const slug = SLUG.safeParse(req.nextUrl.searchParams.get("slug"));
  if (!slug.success) return jsonError("Invalid plan", 400, { code: "invalid-plan" });
  return jsonOk({ checks: await listLiveChecks(ctx.id, slug.data) });
}

/**
 * POST: look at one item on the live site now, or say what you saw. Auth: the
 * browser's cookie session of someone who can change the project. A token has
 * no way in: a session that built an item cannot be the one that proves it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const ctx = await open(params);
  if (ctx instanceof NextResponse) return ctx;
  const { userId, id: projectId, dossier } = ctx;
  if (dossier.readonly || (await isDemoUserId(userId)))
    return jsonError("You can read this plan, not change it.", 403, { code: "readonly" });
  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  const repoPath = gitUrl ? githubRepoPath(gitUrl) : null;
  if (!repoPath) return jsonError("Not found", 404, { code: "not-found" });
  const { slug } = body;
  const prd = await loadPrdPage({
    gitUrl,
    viewerId: userId,
    slug,
    build: buildReaderFor(userId, gitUrl, dossier.userProject?.liveUrl),
    keptFor: () => listPrdItemRevisions({ userId, repoPath, slug }),
  });
  const item =
    prd.state === "ready"
      ? prd.data.phases.flatMap((p) => p.items).find((i) => i.id === body.item)
      : undefined;
  if (!item) return jsonError("That item is not in the plan any more.", 404, { code: "no-item" });
  const about = {
    userId,
    projectId,
    slug,
    item: item.id,
    commit: item.pullRequest?.mergeCommit ?? null,
  };

  if (body.verdict !== "look") {
    const check = await insertLiveCheck({
      ...about,
      ok: body.verdict === "works",
      seenBy: "person",
      notes: body.words ? [body.words] : [],
    });
    return jsonOk({ check });
  }
  const site = dossier.userProject?.liveUrl;
  if (!site) return jsonError("This project has no live address yet.", 409, { code: "no-site" });
  const steps = liveSteps(item, site);
  if (steps.length === 0)
    return jsonError(
      "This item names no page and words Loki can look for. Try it yourself and say how it went.",
      409,
      { code: "nothing-to-open" },
    );
  if (!checkRateLimit(`live-check:${userId}`, LOOKS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("Loki looked many times this hour. Try again later.", 429);
  const check = await runLiveCheck({ ...about, steps });
  return check
    ? jsonOk({ check })
    : jsonError("Loki has no browser here just now. Try it yourself and say how it went.", 503);
}
