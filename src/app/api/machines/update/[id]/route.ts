import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { jsonError, readIdParam } from "@/lib/api/route-helpers";
import { getCommandById } from "@/db/queries/pending-commands";
import { readUpdateAnswer, type UpdateAnswer } from "@/lib/machines/app-update";

export const dynamic = "force-dynamic";

export type UpdateResult = { answer?: UpdateAnswer; failed?: string };

/** GET: what the computer answered; nothing yet while it downloads. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getSessionUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const cmd = await getCommandById(id);
  if (!cmd || cmd.userId !== userId || cmd.type !== "app_update")
    return jsonError("Not found", 404);
  const said = cmd.result as { ok?: unknown; text?: unknown; error?: unknown } | null;
  const answer = said?.ok === true ? readUpdateAnswer(said.text) : null;
  const result: UpdateResult = !cmd.executedAt
    ? {}
    : answer
      ? { answer }
      : { failed: String(said?.error ?? "").slice(0, 200) || "The computer could not do it." };
  return NextResponse.json({ ok: true, ...result }, { headers: { "Cache-Control": "no-store" } });
}
