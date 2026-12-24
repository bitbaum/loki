import { NextRequest, NextResponse } from "next/server";
import { getPersonSessionUserId } from "@/lib/session";
import { isOperatorId } from "@/lib/auth/operator";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { BUILT_PRICE, PRICING_PLANS } from "@/config/plans";
import { planChangeBefore, savePlanChange } from "@/db/queries/owner-settings";
import type { Plan } from "@/db/schema/users";
import { loadBusinessModel } from "@/lib/admin/business-model";
import { previewPlanChange, refusal } from "@/lib/admin/plan-change";
import { orangeCatPayUrl } from "@/lib/oc-pay";
import { loadOwnerSettings } from "@/lib/owner-settings/load";
import { PLAN_LIMITS, planEngineUsd } from "@/lib/plan";

const PLAN = z.enum(["personal", "pro", "team"]);
const Yes = { yesLoss: z.boolean().optional(), yesOrangeCat: z.boolean().optional() };
const Body = z.discriminatedUnion("do", [
  z.object({
    do: z.enum(["preview", "save"]),
    plan: PLAN,
    priceMonthly: z.number().int().min(1).max(10_000),
    engineUsd: z.number().int().min(0).max(10_000),
    ...Yes,
  }),
  z.object({ do: z.literal("undo"), plan: PLAN, ...Yes }),
]);

const termsNow = (plan: Plan) => ({
  priceMonthly: PRICING_PLANS.find((p) => p.key === plan)?.priceMonthly ?? 0,
  engineUsd: planEngineUsd(plan),
});

/**
 * POST /api/admin/plans: try, save or undo a plan's price and AI time. The
 * owner's own session only; anyone else gets the answer of an address that
 * does not exist. A pass already paid keeps the time it was granted.
 */
export async function POST(req: NextRequest) {
  const userId = await getPersonSessionUserId();
  if (!userId || !isOperatorId(userId))
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;

  // Read first, so two browser tabs or two servers never work from an old price.
  await loadOwnerSettings();
  const { plan } = body;
  const from = termsNow(plan);
  let change: { priceMonthly: number | null; engineUsd: number | null };
  if (body.do === "undo") {
    const before = await planChangeBefore(plan);
    if (!before) return NextResponse.json({ error: "There is nothing to undo." }, { status: 409 });
    change = before;
  } else {
    change = { priceMonthly: body.priceMonthly, engineUsd: body.engineUsd };
  }
  const to = {
    priceMonthly: change.priceMonthly ?? BUILT_PRICE[plan],
    engineUsd: change.engineUsd ?? PLAN_LIMITS.engineUsdPerPass[plan],
  };
  const preview = previewPlanChange({
    trial: { plan, ...to },
    priceNow: from.priceMonthly,
    finance: loadBusinessModel(process.env, undefined, { plan, ...to }),
    onSale: orangeCatPayUrl(plan) !== null,
  });
  if (body.do === "preview") return NextResponse.json({ from, to, preview });

  const why = refusal(preview, { loss: body.yesLoss, orangeCat: body.yesOrangeCat });
  if (why) return NextResponse.json({ error: why, from, to, preview }, { status: 409 });
  await savePlanChange({ userId, plan, change, from, to });
  await loadOwnerSettings();
  return NextResponse.json({ from, to: termsNow(plan), saved: true });
}
