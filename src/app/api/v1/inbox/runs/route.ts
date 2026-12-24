import { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/lib/api/route-helpers";
import { dismissInboxRuns } from "@/db/queries/inbox-runs";
import { getPromptsByRunIds } from "@/db/queries/prompt-history";
import { resolveEscalation } from "@/db/queries/run-escalations";
import { promptDisplay } from "@/lib/activity-status";
import { getSessionUserId } from "@/lib/session";
import { isValidUuid } from "@/lib/utils";

export const dynamic = "force-dynamic";

const Body = z.object({ runIds: z.array(z.string().uuid()).min(1).max(400) });

/**
 * The Inbox's failed runs, decided where they are listed.
 *
 * GET  ?run=<id>&intent=<intent> — what that run was asked to do, in the words
 *      it was given. Empty when nobody recorded them.
 * POST { runIds } — put the failures away. They stay in Activity.
 *
 * Auth: the browser's cookie session; both answer for that account's runs only.
 */
export async function GET(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const run = req.nextUrl.searchParams.get("run") ?? "";
  if (!isValidUuid(run)) return jsonError("No such run.", 404);
  const prompt = (await getPromptsByRunIds(userId, [run])).get(run);
  if (!prompt) return jsonOk({ task: "" });
  const intent = req.nextUrl.searchParams.get("intent") ?? "custom";
  return jsonOk({ task: promptDisplay({ ...prompt, intent }).task ?? "" });
}

export async function POST(req: NextRequest) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return jsonError("Say which runs to put away.", 400);
  const done = await dismissInboxRuns(userId, parsed.data.runIds);
  if (done.length === 0) return jsonError("No such runs.", 404);
  // This line also speaks for the "runs in a row failed" alert (lib/inbox/subject),
  // so deciding it closes that ladder, as putting the alert away does.
  for (const projectKey of new Set(done)) await resolveEscalation(userId, projectKey, "manual");
  return jsonOk({ dismissed: done.length });
}
