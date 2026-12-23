import { NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getCommandById } from "@/db/queries/pending-commands";
import { isValidUuid } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** GET /api/machines/check-tools/:id — pending until the runner has re-probed. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isValidUuid(id)) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const cmd = await getCommandById(id);
  if (!cmd || cmd.userId !== userId || cmd.type !== "provider_check")
    return NextResponse.json({ error: "not found" }, { status: 404 });
  const noStore = { headers: { "Cache-Control": "no-store" } };
  if (!cmd.executedAt) return NextResponse.json({ status: "pending" }, noStore);
  const result = cmd.result as { ok?: boolean; error?: string } | null;
  if (!result?.ok)
    return NextResponse.json(
      {
        status: "error",
        error: String(result?.error ?? "The check did not finish.").slice(0, 160),
      },
      noStore,
    );
  return NextResponse.json({ status: "ready" }, noStore);
}
