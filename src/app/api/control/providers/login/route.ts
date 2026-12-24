import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { enqueuePendingCommand } from "@/db/queries/pending-commands";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";
import { ComputerId, NOT_YOUR_COMPUTER, commandTarget } from "@/lib/machines/command-target";
import { readAiTools } from "@/lib/machines/ai-tools";
import { loginPlan } from "@/lib/agents/provider-auth";
import { flagState } from "@/config/flags";

export const dynamic = "force-dynamic";

/**
 * Start an AI tool's own sign-in on a machine. Who may: a signed-in person, on
 * a computer of their own; on Loki Cloud only the operator. That is checked
 * here on every call, so LOKI_PROVIDER_LOGIN opens nothing to anyone: it is on
 * unless set to off, which stops every sign-in from the page.
 *
 * Grok is locked: no plan, no start; Cursor only where the account turned it
 * on. `dryRun` returns the plan and stops before any vendor call. A real start
 * queues `provider_login` for that machine's runner; the answer is read at
 * resultUrl: only a user code and a link.
 */
export async function POST(req: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as {
    provider?: unknown;
    dryRun?: unknown;
    channel?: unknown;
    computer?: unknown;
  };
  // A person's own computer is theirs to sign in on. Loki Cloud is shared
  // infrastructure: its sign-in stays with the accounts allowed to run it.
  const channel = body.channel === "local" ? "local" : "cloud";
  if (channel === "cloud" && !(await isFleetInfrastructureAllowed(userId).catch(() => false)))
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const id = typeof body.provider === "string" ? body.provider : "";
  const plan = loginPlan(id);
  // Off until the account turns it on in Compute: no sign-in starts either.
  const off =
    (SWITCHABLE_AI_TOOLS as readonly string[]).includes(id) &&
    !(await readAiTools(userId).catch((): string[] => [])).includes(id as never);
  if (!plan || off)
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
  if (!flagState("LOKI_PROVIDER_LOGIN").on)
    return NextResponse.json(
      {
        error:
          "Sign-in from this page is switched off on this server. Use the machine's terminal for now.",
        code: "runner-login-not-wired",
      },
      { status: 501 },
    );
  const computer = ComputerId.safeParse(body.computer);
  const target = computer.success ? await commandTarget(userId, channel, computer.data) : null;
  if (!target) return NextResponse.json({ error: NOT_YOUR_COMPUTER }, { status: 404 });
  const commandId = await enqueuePendingCommand({
    userId,
    type: "provider_login",
    payload: { provider: id, ...target },
  });
  return NextResponse.json({
    ok: true,
    commandId,
    resultUrl: `/api/control/providers/login/${commandId}`,
  });
}
