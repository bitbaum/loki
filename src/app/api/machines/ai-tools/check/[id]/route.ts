import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { jsonError } from "@/lib/api/route-helpers";
import { readIdParam } from "@/lib/api/route-helpers";
import { getCommandById } from "@/db/queries/pending-commands";
import { getExecutionAccess } from "@/lib/execution-access";

export const dynamic = "force-dynamic";

/** GET — whether the forced AI-tool check has finished on the machine. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const id = await readIdParam(params);
  if (id instanceof NextResponse) return id;
  const cmd = await getCommandById(id);
  if (!cmd || cmd.userId !== userId || cmd.type !== "provider_check")
    return jsonError("Not found", 404);
  const channel = (cmd.payload as { channel?: unknown } | null)?.channel;
  if (channel === "cloud") {
    const access = await getExecutionAccess(userId).catch(() => null);
    if (!access?.cloudBuilderAllowed) return jsonError("Forbidden", 403);
  }
  const noStore = { headers: { "Cache-Control": "no-store" } };
  if (!cmd.executedAt) return NextResponse.json({ ok: true, status: "pending" }, noStore);
  const result = cmd.result as { ok?: boolean; error?: string } | null;
  if (!result?.ok)
    return NextResponse.json(
      {
        ok: true,
        status: "error",
        error: String(result?.error ?? "The AI tool check failed").slice(0, 160),
      },
      noStore,
    );
  return NextResponse.json({ ok: true, status: "ready" }, noStore);
}
