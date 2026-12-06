/**
 * /api/control/session-index/<id> — one session, by its index id
 * ("cloud:Heidi~8ff7d94e") or its tab. Browser session or `ck_` token.
 *
 *  GET   the session's row (state, liveness, model, title, what it runs).
 *  PATCH { "title": "Heidi · drills, articles & verb forms" } renames it:
 *        the tab and every session list then show the title, not the tab id.
 */
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiActor } from "@/lib/session";
import { mayPeekTab } from "@/lib/peek-access";
import { findSession } from "@/lib/session-index-load";
import { setRunSessionTitle } from "@/db/queries/orchestration-runs";
import { sessionNameArg } from "@/lib/agents/claude-models";

export const dynamic = "force-dynamic";

const notFound = () =>
  NextResponse.json({ error: "No such session", code: "session-not-found" }, { status: 404 });

async function sessionFor(id: string) {
  const actor = await getApiActor();
  if (!actor) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  const session = await findSession(actor.userId, decodeURIComponent(id));
  if (!session || (session.tab && !mayPeekTab(session.tab, actor.via)))
    return { error: notFound() };
  return { actor, session };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const found = await sessionFor((await params).id);
  if ("error" in found) return found.error;
  return NextResponse.json(
    { session: found.session },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const RenameBody = z.object({ title: z.string().trim().min(1).max(80) });

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const found = await sessionFor((await params).id);
  if ("error" in found) return found.error;
  const body = await readJsonBody(req, RenameBody);
  if (body instanceof NextResponse) return body;
  const title = sessionNameArg(body.title);
  if (!title)
    return NextResponse.json({ error: "title: needs letters or digits" }, { status: 400 });
  const { session, actor } = found;
  if (!session.runId || !(await setRunSessionTitle(actor.userId, session.runId, title))) {
    return NextResponse.json(
      {
        error:
          "This session has no run of its own to carry a title; a project's shared tab is named after its project.",
        code: "session-not-renamable",
      },
      { status: 409 },
    );
  }
  return NextResponse.json({ ok: true, session: { ...session, title } });
}
