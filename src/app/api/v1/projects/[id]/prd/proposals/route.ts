import { NextResponse, type NextRequest } from "next/server";
import { recordControlAuditEvent } from "@/db/queries/control-audit-events";
import { jsonError, jsonOk, readJsonBody, z } from "@/lib/api/route-helpers";
import { getGithubToken } from "@/lib/github-token";
import { clearPrdCache } from "@/lib/prd/load";
import {
  acceptProposal,
  declineProposal,
  githubCall,
  readProposals,
  type PrdProposal,
} from "@/lib/prd/proposals";
import { prdEditor } from "@/lib/prd/route-access";

export type PrdProposalsRead = {
  ok: true;
  /** Null: not read, and why is in `why`. */
  proposals: PrdProposal[] | null;
  why: "not-connected" | "unread" | null;
};

const AnswerBody = z.object({
  number: z.number().int().positive(),
  head: z.string().regex(/^[0-9a-f]{40}$/),
  answer: z.enum(["accept", "decline"]),
});

/**
 * /api/v1/projects/:id/prd/proposals: PRD versions that wait (R5.6.6).
 *
 * GET                        the waiting ones, with what each changes.
 * POST {number,head,answer}  accept one (it is merged) or not (it is closed).
 *
 * Auth: the browser's cookie session of someone who may change the project,
 * and their own GitHub sign-in for the pull request itself.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await prdEditor(params);
  if (who instanceof NextResponse) return who;
  const none: PrdProposalsRead = { ok: true, proposals: [], why: null };
  if (!who.repoPath) return NextResponse.json(none);
  const token = await getGithubToken(who.userId).catch(() => null);
  const proposals = token
    ? await readProposals(githubCall(token), who.repoPath).catch(() => null)
    : null;
  const read: PrdProposalsRead = {
    ok: true,
    proposals,
    why: !token ? "not-connected" : proposals ? null : "unread",
  };
  return NextResponse.json(read, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const body = await readJsonBody(req, AnswerBody);
  if (body instanceof NextResponse) return body;
  const who = await prdEditor(params);
  if (who instanceof NextResponse) return who;
  if (!who.repoPath) return jsonError("Not found", 404, { code: "not-found" });
  const token = await getGithubToken(who.userId).catch(() => null);
  if (!token) return jsonError("Connect GitHub first.", 409, { code: "not-connected" });
  const act = body.answer === "accept" ? acceptProposal : declineProposal;
  const result = await act(githubCall(token), who.repoPath, body).catch(() => null);
  if (!result) return jsonError("GitHub did not answer. Look again before you try once more.", 502);
  if (!result.ok) return jsonError(result.why, result.status);
  void recordControlAuditEvent({
    userId: who.userId,
    event: "prd_build",
    source: "api/v1/projects/prd/proposals",
    action: body.answer === "accept" ? "version-accepted" : "version-declined",
    reason: `${body.answer === "accept" ? "Accepted" : "Declined"} a PRD version (#${body.number})`,
    meta: { projectId: who.projectId, pull: body.number },
  });
  clearPrdCache();
  return jsonOk({ answer: body.answer });
}
