/**
 * Which key a builder's unit holds for a run that is not on the person's own
 * engine. Pure, so the money rule is tested without a box:
 *
 *   welcome build   a pass to Loki's free models, and no key
 *   plan build      the person's own plan key, capped by the vendor at what
 *                   their pass includes; never Loki's
 *   the operator    Loki's key, under its monthly cap
 *   anything else   nothing
 */
import { claudeCodeGatewayEnv } from "@bitbaum/ai-kit/plan-keys";
import { RUN_ENGINE, type RunEngine } from "./allowance";
import { freeBuildEnv, type FreeBuildEngine } from "./free-engine";

export function unitEngineEnv(input: {
  userId: string;
  engine: RunEngine | null;
  planKey: string | null;
  lokiKey: string | null;
  free: FreeBuildEngine;
}): Record<string, string> {
  switch (input.engine) {
    case RUN_ENGINE.FREE_WELCOME:
      return input.free.state === "ready" ? freeBuildEnv(input.userId, input.free.models) : {};
    case RUN_ENGINE.LOKI_PLAN:
      return claudeCodeGatewayEnv(input.planKey);
    case RUN_ENGINE.LOKI_OPERATOR:
      return claudeCodeGatewayEnv(input.planKey ?? input.lokiKey);
    default:
      return {};
  }
}
