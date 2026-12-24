/**
 * GET/PATCH /api/settings/build-engine — what this account's builds run on.
 *
 * "own" (the default): the person's sign-in in their builder, or a key they
 * marked for building. Nothing counted. "loki": what Loki offers: welcome
 * builds on free models, and a subscriber's monthly builds on their capped
 * plan key. The box writes the matching key into their unit
 * (scripts/write-tenant-engines.ts); Loki's paid key is the operator's only.
 * A dispatch with nothing left is refused with the way forward.
 */
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, jsonOk, jsonError, z } from "@/lib/api/route-helpers";
import { getApiUserId } from "@/lib/session";
import { setBuildEngine } from "@/db/queries/users";
import { BUILD_ENGINE_CHOICES } from "@/db/schema/users";
import { hasPlanKey, resolveRunEngine } from "@/lib/build-engine/resolve";
import { readFreeBuildEngine } from "@/lib/build-engine/free-engine";
import { isOperatorId } from "@/lib/auth/operator";
import {
  LOKI_BUILD_ENGINE_KEY_VAR,
  WELCOME_BUILDS,
  WELCOME_BUILDS_RULE,
} from "@/config/welcome-changes";
import { PLAN_LIMITS, planEngineUsd } from "@/lib/plan";
import { getUserById } from "@/db/queries/users";

export const runtime = "nodejs";

/** Is there anything of Loki's this account could build on, on this server? */
async function lokiOffers(userId: string): Promise<boolean> {
  if (isOperatorId(userId) && process.env[LOKI_BUILD_ENGINE_KEY_VAR]?.trim()) return true;
  const [free, planKey] = await Promise.all([
    readFreeBuildEngine(),
    hasPlanKey(userId).catch(() => false),
  ]);
  return planKey || free.state !== "none";
}

async function view(userId: string) {
  const [user, resolved, lokiAvailable] = await Promise.all([
    getUserById(userId),
    resolveRunEngine(userId),
    lokiOffers(userId),
  ]);
  const plan = user?.plan ?? "free";
  return {
    choice: user?.buildEngine ?? "own",
    lokiAvailable,
    welcomeBuilds: WELCOME_BUILDS,
    // A plan's builds run on its AI time: none to give, none to count.
    planBuildsMonthly: planEngineUsd(plan) > 0 ? PLAN_LIMITS.buildsMonthly[plan] : 0,
    welcomeLeft: resolved.allowance?.welcomeLeft ?? null,
    planLeft: resolved.allowance?.planLeft ?? null,
    exhausted: resolved.ok ? null : resolved.message,
  };
}

export async function GET() {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  return jsonOk(await view(userId));
}

const Body = z.object({ choice: z.enum(BUILD_ENGINE_CHOICES) });

export async function PATCH(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return jsonError("Unauthorized", 401);
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  if (body.choice === "loki" && !(await lokiOffers(userId)))
    return jsonError(
      `${WELCOME_BUILDS_RULE} No free model can take a build on this server, so build on your own.`,
      409,
    );
  await setBuildEngine(userId, body.choice);
  return jsonOk(await view(userId));
}
