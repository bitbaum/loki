import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { getCommandById } from "@/db/queries/pending-commands";
import { parseLoginOutput } from "@/lib/agents/provider-auth";

export const dynamic = "force-dynamic";

/** The answer to a sign-in start: only the user code and approval link. Owner/admin only. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const cmd = await getCommandById(id);
  if (!cmd || cmd.userId !== userId || cmd.type !== "provider_login")
    return NextResponse.json({ error: "not found" }, { status: 404 });
  // The asker's own command. A sign-in on Loki Cloud is also checked again.
  const onOwnComputer = (cmd.payload as { channel?: unknown } | null)?.channel === "local";
  if (!onOwnComputer && !(await isFleetInfrastructureAllowed(userId).catch(() => false)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const noStore = { headers: { "Cache-Control": "no-store" } };
  if (!cmd.executedAt) return NextResponse.json({ status: "pending" }, noStore);
  const result = cmd.result as { ok?: boolean; text?: string; error?: string } | null;
  if (!result?.ok)
    return NextResponse.json(
      { status: "error", error: String(result?.error ?? "Sign-in failed").slice(0, 120) },
      noStore,
    );
  // Re-parse: even a misbehaving runner can only ever put a code and a link on screen.
  const { code, url } = parseLoginOutput(result.text ?? "");
  let parsed: { code?: unknown; url?: unknown } = {};
  try {
    parsed = JSON.parse(result.text ?? "{}");
  } catch {
    /* fall back to parseLoginOutput on the raw text */
  }
  const safe = parseLoginOutput(`${String(parsed.url ?? "")} ${String(parsed.code ?? "")}`);
  return NextResponse.json(
    { status: "ready", code: safe.code ?? code, url: safe.url ?? url },
    noStore,
  );
}
