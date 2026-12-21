import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { loginPlan } from "@/lib/agents/provider-auth";

export const dynamic = "force-dynamic";

/**
 * Start a provider sign-in. Owner/admin only. Grok and Cursor are locked: no
 * plan, no start. `dryRun` returns the plan and stops before any vendor call.
 * A real start queues `provider_login` for the cloud runner (which runs it as
 * its own user); the answer is read at resultUrl: only a user code and a link.
 */
export async function POST(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    provider?: unknown;
    dryRun?: unknown;
    channel?: unknown;
  };
  // A person's own computer is theirs to sign in on. Loki Cloud is shared
  // infrastructure: its sign-in stays with the accounts allowed to run it.
  const channel = body.channel === "local" ? "local" : "cloud";
  if (channel === "cloud" && !(await isFleetInfrastructureAllowed(userId).catch(() => false)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = typeof body.provider === "string" ? body.provider : "";
  const plan = loginPlan(id);
  if (!plan)
    return NextResponse.json({ error: "Needs the owner's yes", code: "locked" }, { status: 403 });
  if (body.dryRun === true)
    return NextResponse.json({
      dryRun: true,
      provider: id,
      steps: [
        ...(plan.install ? [`if missing: ${plan.install.join(" ")}`] : []),
        plan.argv.join(" "),
      ],
      command: plan.argv.join(" "),
      unsetEnv: plan.unsetEnv,
    });
  // The runner handler ships with a runner release, not this web deploy. Until
  // that release is on the cloud runner, an older runner would never claim the
  // command, so say so instead of leaving a button that spins. Switched on with
  // LOKI_PROVIDER_LOGIN=on once the runner carries `provider_login`.
  // (Both runners have carried the handler since 5 Dec 2026: checked on the
  // box and on Loki Desktop 0.8.77, 15 Dec.)
  if (process.env.LOKI_PROVIDER_LOGIN === "off")
    return NextResponse.json(
      {
        error:
          "Sign-in from this page is switched off on this server. Use the machine's terminal for now.",
        code: "runner-login-not-wired",
      },
      { status: 501 },
    );
  const commandId = await enqueuePendingCommand({
    userId,
    type: "provider_login",
    payload: { provider: id, channel },
  });
  return NextResponse.json({
    ok: true,
    commandId,
    resultUrl: `/api/control/providers/login/${commandId}`,
  });
}
