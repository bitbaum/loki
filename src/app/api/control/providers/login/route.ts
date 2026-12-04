import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { loginPlan } from "@/lib/agents/provider-auth";

export const dynamic = "force-dynamic";

/**
 * Start a provider sign-in. Owner/admin only. Grok and Cursor are locked: no
 * plan, no start. `dryRun` returns the plan and stops before any vendor call.
 * The live runner leg (stream back only code + link) is not wired yet, so a
 * non-dry request answers 501 rather than pretending.
 */
export async function POST(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!(await isFleetInfrastructureAllowed(userId).catch(() => false)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const body = (await req.json().catch(() => ({}))) as { provider?: unknown; dryRun?: unknown };
  const id = typeof body.provider === "string" ? body.provider : "";
  const plan = loginPlan(id);
  if (!plan)
    return NextResponse.json({ error: "Needs the owner's yes", code: "locked" }, { status: 403 });
  if (body.dryRun === true)
    return NextResponse.json({
      dryRun: true,
      provider: id,
      command: plan.argv.join(" "),
      unsetEnv: plan.unsetEnv,
    });
  return NextResponse.json(
    { error: "the runner sign-in leg is not wired yet", code: "runner-login-not-wired" },
    { status: 501 },
  );
}
