import { NextResponse, type NextRequest } from "next/server";
import { getProjectDossier } from "@/db/queries/project-dossier";
import { jsonError, jsonOk, readIdParam, readJsonBody, z } from "@/lib/api/route-helpers";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { isDemoUserId } from "@/lib/demo-guard";
import { callGroqText, GROQ_STRONG_MODEL } from "@/lib/groq";
import { askPrompt, PRD_ASK_SYSTEM, PRD_QUESTION_MAX, prdFacts, strayFigures } from "@/lib/prd/ask";
import { loadPrdSections } from "@/lib/prd/load";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { checkRateLimit } from "@/lib/rate-limit";
import { getSessionUserId } from "@/lib/session";
import { aiShareSpent } from "@/lib/ai-budget/payer";

const Body = z.object({
  slug: z.string().regex(/^[\w.-]{1,150}$/),
  question: z.string().trim().min(2).max(PRD_QUESTION_MAX),
  item: z.string().max(12).nullish(),
  before: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(2000) }))
    .max(6)
    .default([]),
});
const QUESTIONS_PER_HOUR = 40;

/**
 * POST /api/v1/projects/:id/prd/ask {slug,question,item?,before?}: a question
 * about the plan, answered from the page's own facts (R5.1). It writes nothing.
 *
 * Auth: the browser's cookie session; the project is read as this account, so
 * whoever may read the PRD may ask it.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401, { code: "unauthorized" });
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const dossier = await getProjectDossier(userId, id).catch(() => null);
  if (!dossier) return jsonError("Not found", 404, { code: "not-found" });
  if (await isDemoUserId(userId))
    return jsonError("The demo cannot ask questions.", 403, { code: "demo-read-only" });
  if (!checkRateLimit(`prd-ask:${userId}`, QUESTIONS_PER_HOUR, RATE_LIMIT_WINDOW_LONG_MS))
    return jsonError("That is many questions in an hour. Try again in a little while.", 429, {
      code: "rate-limited",
    });

  const gitUrl = dossier.userProject?.gitUrl ?? dossier.detail.project.gitUrl;
  const [prd, sections] = await Promise.all([
    loadProjectPrd({
      viewerId: userId,
      ownerId: dossier.userProject?.userId ?? dossier.ownerId,
      project: dossier.detail.project,
      userProject: dossier.userProject,
      gitUrl,
      slug: body.slug,
    }),
    loadPrdSections({ gitUrl, viewerId: userId, slug: body.slug }).catch(() => null),
  ]);
  if (prd.state !== "ready")
    return jsonError("The PRD could not be read just now.", 409, { code: "unreadable" });
  const facts = prdFacts({
    data: prd.data,
    sections: sections ?? [],
    question: body.question,
    itemId: body.item,
    now: Date.now(),
  });
  // Only what the person asked may bring a figure of its own; an earlier
  // answer was checked when it was given, but it came back from the browser.
  const asked = [body.question, ...body.before.map((m) => (m.role === "user" ? m.content : ""))];
  const known = `${facts}\n${asked.join("\n")}`;
  const prompt = askPrompt({ facts, question: body.question, before: body.before });
  try {
    // A second try is told what was wrong with the first.
    let wrong: string[] = [];
    for (let tries = 0; tries < 2; tries++) {
      const answer = await callGroqText(
        wrong.length
          ? `${prompt}\n\nYour last answer named ${wrong.join(", ")}, which the facts do not have. Answer without it.`
          : prompt,
        {
          feature: "prd-ask",
          payer: { userId },
          systemPrompt: PRD_ASK_SYSTEM,
          model: GROQ_STRONG_MODEL,
          maxTokens: 900,
          temperature: 0,
          timeoutMs: 20_000,
        },
      );
      wrong = strayFigures(answer, known);
      if (wrong.length === 0 && answer.trim()) return jsonOk({ answer: answer.trim() });
    }
  } catch (e) {
    const spent = aiShareSpent(e);
    if (spent) return jsonError(spent, 429, { code: "share-spent" });
    return jsonError("No AI answered just now. Ask again in a moment.", 503, { code: "no-model" });
  }
  return jsonError(
    "The answer named a number or an item this PRD does not have, so it is not shown. Ask it another way.",
    422,
    { code: "unsure" },
  );
}
