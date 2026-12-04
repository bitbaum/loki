import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { getRuntimeSnapshots } from "@/db/queries/runtime-snapshots";
import { buildPanel, FAILOVER_ORDER } from "@/lib/agents/provider-auth";

export const dynamic = "force-dynamic";

/**
 * The provider sign-in panel's data. Owner/admin only (server-side): words and
 * one expiry date per provider per runner — never a token, never file content.
 */
export async function GET() {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await isFleetInfrastructureAllowed(userId).catch(() => false)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const snapshots = await getRuntimeSnapshots(userId).catch(() => []);
  return NextResponse.json({
    failoverOrder: FAILOVER_ORDER,
    runners: snapshots.map((r) => ({
      channel: r.channel,
      observedAt: r.updatedAt.toISOString(),
      rows: buildPanel(r.providerInventory),
    })),
  });
}
