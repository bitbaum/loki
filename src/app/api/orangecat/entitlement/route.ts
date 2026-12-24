import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { PLAN_VALUES } from "@/db/schema/users";
import { getUserByOrangeCatActorId } from "@/db/queries/users";
import { insertAlert } from "@/db/queries/alerts";
import { configuredOperatorUserId } from "@/lib/auth/operator";
import { logDebug } from "@/db/queries/debug-logs";
import { readSignedOrangeCatBody } from "@/lib/integrations/orangecat-webhook";
import { grantPass } from "@/lib/billing/grant-pass";
import { mailPassReceipt } from "@/lib/billing/pass-mails";

/**
 * OrangeCat-rail entitlement webhook — the settlement signal (scope §4a).
 *
 * When a Bitcoin payment for a Loki pass settles on OrangeCat, OC POSTs
 * here signed with a shared secret. We verify, map the OC actor → Loki
 * user, and grant the plan with a time-boxed expiry (BTC has no native
 * recurring). The oc_billing_grants ledger makes it idempotent — a retried
 * webhook is a no-op — and the operator's own grant takes the same path
 * (lib/billing/grant-pass), so the two cannot come to differ.
 *
 * Fail-closed: no shared secret configured → 503 (can't verify, so refuse).
 * The OC emitter IS built — `src/services/loki/entitlement-notify.ts` in
 * the orangecat repo signs and POSTs here from handlePaymentConfirmed. Both ends
 * stay inert until the shared ORANGECAT_WEBHOOK_SECRET is set on both boxes; once
 * it is, a settled BTC payment on OrangeCat grants the plan here automatically.
 */
const Body = z.object({
  actorId: z.string().uuid(),
  plan: z.enum(PLAN_VALUES as unknown as [string, ...string[]]),
  externalId: z.string().trim().min(1).max(200),
  periodDays: z.number().int().positive().max(3660).default(30),
  amountBtc: z.string().trim().max(32).optional(),
});

export async function POST(req: NextRequest) {
  const dataOrResp = await readSignedOrangeCatBody(req, Body, "entitlement webhook not configured");
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { actorId, plan, externalId, periodDays, amountBtc } = dataOrResp;

  try {
    const user = await getUserByOrangeCatActorId(actorId);
    if (!user) {
      // Payment settled on OC but no Loki account links this actor yet.
      // 200 (don't make OC retry forever) but record it so it's not silently lost.
      await logDebug({
        source: "orangecat/entitlement",
        level: "warn",
        message: "grant for unlinked actor — no Loki user",
        meta: { actorId, plan, externalId },
      }).catch(() => {});
      // Someone paid and has nothing: a person has to put it right today.
      const operatorId = configuredOperatorUserId();
      if (operatorId)
        await insertAlert({
          userId: operatorId,
          type: "pass_unclaimed",
          severity: "critical",
          title: "Someone paid for a plan and did not get it",
          description: `OrangeCat reports a paid ${plan} pass from an account that is not connected to Loki. Payment reference: ${externalId}. Find the person on OrangeCat, then give them the plan by hand.`,
          actionUrl: "/admin/people",
        }).catch(() => {});
      return NextResponse.json({ ok: true, granted: false, reason: "no-linked-user" });
    }

    // The plan and its ledger row, then the AI time it includes: one path for
    // this and the operator's own grant (lib/billing/grant-pass).
    const granted = await grantPass({
      userId: user.id,
      externalId,
      plan: plan as (typeof PLAN_VALUES)[number],
      periodDays,
      amountBtc: amountBtc ?? null,
      engineWanted: true,
    });
    if (!granted) {
      // Duplicate settlement id — already granted. Idempotent no-op.
      return NextResponse.json({ ok: true, granted: false, deduped: true });
    }

    const { expiresAt, engine } = granted;
    await mailPassReceipt(user.email, {
      plan: plan as (typeof PLAN_VALUES)[number],
      expiresAt,
      periodDays,
      amountBtc: amountBtc ?? null,
      reference: externalId,
    }).catch(() => undefined);
    await logDebug({
      source: "orangecat/entitlement",
      level: "info",
      message: `BTC pass granted: ${plan} until ${expiresAt.toISOString()}`,
      meta: {
        userId: user.id,
        plan,
        periodDays,
        externalId,
        amountBtc: amountBtc ?? null,
        rail: "orangecat-btc",
        engine: engine?.ok ? { limitUsd: engine.limitUsd } : { none: engine?.reason ?? "not-due" },
      },
    }).catch(() => {});

    return NextResponse.json({ ok: true, granted: true, plan, expiresAt: expiresAt.toISOString() });
  } catch (err) {
    // A DB blip must not look like a bad request — 500 so OC retries the (idempotent) event.
    console.error("[orangecat/entitlement] failed:", (err as Error).message);
    return NextResponse.json({ error: "grant failed" }, { status: 500 });
  }
}
