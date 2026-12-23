import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError, readIdParam } from "@/lib/api/route-helpers";
import { getCommandById } from "@/db/queries/pending-commands";
import { mayCleanMachine } from "@/lib/machines/cleanup-access";
import { readCleanupAnswer } from "@/lib/machines/cleanup-answer";

export const dynamic = "force-dynamic";

/** GET — the machine's plan, or what became of the confirmed one. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const cmd = await getCommandById(id);
  if (!cmd || cmd.userId !== userId || cmd.type !== "machine_cleanup")
    return jsonError("Not found", 404);
  const local = (cmd.payload as { channel?: unknown } | null)?.channel === "local";
  if (!mayCleanMachine(userId, local ? "local" : "cloud")) return jsonError("Forbidden", 403);
  const answer = cmd.executedAt ? readCleanupAnswer(cmd.result) : { status: "pending" as const };
  return NextResponse.json({ ok: true, ...answer }, { headers: { "Cache-Control": "no-store" } });
}
