import { NextResponse, type NextRequest } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { listTracedPrompts, setPromptItems, shipStatesOfRuns } from "@/db/queries/prompt-trace";
import type { WorkCommitRow } from "@/db/schema";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { githubGraph } from "@/lib/ci-checks-read";
import { isDemoUserId } from "@/lib/demo-guard";
import { getGithubToken } from "@/lib/github-token";
import { loadPrdText } from "@/lib/prd/load";
import { itemOrigin } from "@/lib/prd/sources";
import { projectStateKeys } from "@/lib/project-build-status";
import { readCommitTests } from "@/lib/prompts/commit-checks";
import { parseItemList } from "@/lib/prompts/item-ids";
import { askedAgain, gradePrompt, outcomeLine, shippedOf } from "@/lib/prompts/outcome";
import type { CommitView, PromptTraceData } from "@/lib/prompts/view";
import { githubRepoPath } from "@/lib/register/repo-records";
import { getSessionUserId } from "@/lib/session";
import { loadSessionIndex } from "@/lib/session-index-load";

/**
 * /api/v1/projects/:id/prompts — what this account asked for on a project and
 * what came of it (redesign PRD R138).
 *
 * GET   ?item=R74&slug=…  that item: what it is based on, its prompts, commits
 *       ?before=<time>    the next page, older
 * PATCH {prompt, items}   the person's own correction of a prompt's items
 *
 * Auth: the browser's cookie session. Prompts are private to who sent them:
 * someone else on the project sees the item's sources and their own prompts.
 */
const PAGE = 20;
const ITEM = /^[RS](?:\d{5}|\d{1,3})(\.\d{1,3})?[a-z]?$/;

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const query = req.nextUrl.searchParams;
  const item = query.get("item") ?? undefined;
  const slug = query.get("slug") ?? undefined;
  const before = query.get("before") ? new Date(query.get("before")!) : undefined;
  if ((item && !ITEM.test(item)) || (slug && !/^[\w.-]{1,150}$/.test(slug)))
    return jsonError("Invalid item", 400, { code: "invalid-item" });
  if (before && Number.isNaN(before.getTime()))
    return jsonError("Invalid time", 400, { code: "invalid-time" });
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });

  const project = dossier.detail.project;
  const gitUrl = dossier.userProject?.gitUrl ?? project.gitUrl;
  const repo = githubRepoPath(gitUrl);
  const keys = projectStateKeys({
    name: project.name,
    userProjectName: dossier.userProject?.name,
    dirPath: dossier.userProject?.dirPath,
    gitUrl,
  });
  const [found, prd, index, token] = await Promise.all([
    listTracedPrompts(userId, { id: project.id, keys }, { item, before, limit: PAGE + 1 }),
    item ? loadPrdText({ gitUrl, viewerId: userId, slug }).catch(() => null) : null,
    loadSessionIndex(userId).catch(() => null),
    getGithubToken(userId).catch(() => null),
  ]);
  const prompts = found.prompts.slice(0, PAGE);
  const checks = await readCommitTests(
    token ? githubGraph(token) : null,
    repo,
    [...prompts.flatMap((p) => p.commits), ...found.loose].map((c) => ({ sha: c.sha })),
  );
  const commitView = (c: WorkCommitRow): CommitView => ({
    sha: c.sha,
    subject: c.subject,
    at: c.committedAt.toISOString(),
    items: c.items,
    url: repo ? `https://github.com/${repo}/commit/${c.sha}` : null,
    checks: checks.get(c.sha)?.state ?? null,
    promptBy: c.promptBy,
  });
  const now = Date.now();
  const asked = found.prompts.map((p) => ({
    at: p.at.getTime(),
    items: p.items,
    sender: p.sender,
  }));
  const ships = await shipStatesOfRuns(
    userId,
    prompts.flatMap((p) => (p.runId ? [p.runId] : [])),
  ).catch(() => new Map<string, string>());
  const data: PromptTraceData = {
    prompts: prompts.map((p) => {
      const commits = p.commits.map(commitView);
      const facts = {
        at: p.at.getTime(),
        lastAt: p.lastAt?.getTime() ?? null,
        outputTokens: p.outputTokens,
        commits,
        askedAgain: askedAgain({ at: p.at.getTime(), items: p.items, sender: p.sender }, asked),
        shipped: p.runId ? shippedOf(ships.get(p.runId)) : null,
        now,
      };
      return {
        id: p.id,
        ref: p.ref,
        at: p.at.toISOString(),
        text: p.text,
        sender: p.sender,
        how: p.how,
        tool: p.tool,
        model: p.model,
        machine: p.machine,
        branch: p.branch,
        runId: p.runId,
        sessionUrl:
          (p.sessionId && index?.find((s) => s.sessionId === p.sessionId)?.openUrl) || null,
        items: p.items,
        itemsEdited: p.itemsEdited,
        grade: gradePrompt(facts),
        outcome: outcomeLine(facts),
        commits,
      };
    }),
    loose: found.loose.map(commitView),
    more: found.prompts.length > PAGE,
    origin: item && prd ? itemOrigin(prd, item) : null,
  };
  return jsonOk(data);
}

const Fix = z.object({ prompt: z.string().uuid(), items: z.string().max(600) });

export async function PATCH(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  if (await isDemoUserId(userId))
    return jsonError("This is a demo account.", 403, { code: "readonly" });
  const body = await readJsonBody(req, Fix);
  if (body instanceof NextResponse) return body;
  const items = parseItemList(body.items);
  if (!items)
    return jsonError("Write item IDs only, for example R74, R137.3.", 400, { code: "not-items" });
  if (!(await setPromptItems(userId, body.prompt, items)))
    return jsonError("Not found", 404, { code: "not-found" });
  return jsonOk({ items });
}
