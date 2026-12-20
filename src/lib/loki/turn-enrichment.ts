/**
 * Shared Loki turn enrichment powered by `@bitbaum/ai-kit@1.38.0`.
 *
 * - Keeps multi-turn histories lean via `maskStaleToolOutputs` + `planContextBudget`
 *   so long threads stay KV-cache friendly and small models do not drown in old logs.
 * - Extracts validated Screen Suggestion Cards (`parseScreenSuggestions` with
 *   deterministic `matchScreensForQuery` fallback against `LOKI_SCREENS`).
 * - Infers `modelTier` ("small" | "standard" | "frontier") and `tierPolicy` so
 *   the UI can offer a 1-click Frontier escalation button whenever a small/cheap
 *   model answered.
 */

import {
  maskStaleToolOutputs,
  planContextBudget,
  type ContextBudgetPlan,
  type ContextMessage,
} from "@bitbaum/ai-kit/context";
import {
  inferModelTier,
  matchScreensForQuery,
  parseScreenSuggestions,
  tierPolicy,
  type ModelTier,
  type ScreenDefinition,
  type ScreenSuggestion,
} from "@bitbaum/ai-kit/navigator";
import { LOKI_SCREENS, type LokiScreenDef } from "@/config/screen-registry";

export type LokiScreenSuggestion = ScreenSuggestion;

export interface CompactedTurnHistory {
  history: Array<{ role: "user" | "assistant"; content: string }>;
  budget: ContextBudgetPlan;
}

const NAVIGATOR_SCREENS: ScreenDefinition[] = LOKI_SCREENS.map((s) => ({
  id: s.id,
  label: s.label,
  href: s.href,
  whenToUse: s.whenToUse,
  ...(s.tabKind ? { tabKind: s.tabKind } : {}),
  keywords: [...s.keywords],
}));

const SCREEN_BY_ID = new Map<string, LokiScreenDef>(LOKI_SCREENS.map((s) => [s.id, s]));

/**
 * Compact multi-turn history using `@bitbaum/ai-kit/context` observation masking
 * and budget planning while keeping the exact `user | assistant` contract Loki expects.
 */
export function compactTurnHistory(
  history: ReadonlyArray<{ role: "user" | "assistant"; content: string }> | undefined,
  modelName?: string | null,
): CompactedTurnHistory {
  const tier = inferModelTier(modelName ?? undefined);
  const policy = tierPolicy(tier);
  const windowTokens = tier === "small" ? 8_000 : tier === "standard" ? 32_000 : 128_000;
  const maxTurns = tier === "small" ? 8 : tier === "standard" ? 16 : 24;

  if (!history || history.length === 0) {
    return {
      history: [],
      budget: planContextBudget({
        windowTokens,
        reserveOutputTokens: 1_500,
        staticPrefix: "",
        messages: [],
        compactAtRatio: policy.compactAtRatio,
        keepRecentTokens: policy.keepRecentTokens,
      }),
    };
  }

  const contextMessages: ContextMessage[] = history.map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const masked = maskStaleToolOutputs(contextMessages, {
    keepRecentToolResults: 3,
    minCharsToMask: 900,
  });

  const budget = planContextBudget({
    windowTokens,
    reserveOutputTokens: 1_500,
    staticPrefix: "",
    messages: masked.messages,
    compactAtRatio: policy.compactAtRatio,
    keepRecentTokens: policy.keepRecentTokens,
  });

  const startIdx = budget.shouldCompact
    ? Math.max(budget.compactBeforeIndex, masked.messages.length - maxTurns)
    : Math.max(0, masked.messages.length - maxTurns);

  const trimmed = masked.messages.slice(startIdx).map((m) => ({
    role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: m.content,
  }));

  return { history: trimmed, budget };
}

export interface EnrichTurnInput {
  userMessage: string;
  assistantText: string;
  currentRoute?: string | null;
  modelName?: string | null;
  maxSuggestions?: number;
}

export interface EnrichedLokiTurn {
  cleanedText: string;
  screenSuggestions: LokiScreenSuggestion[];
  modelTier: ModelTier;
  offerEscalation: boolean;
}

/**
 * Enrich a completed Loki reply with cleaned prose, validated screen suggestions,
 * and model-tier escalation metadata.
 */
export function enrichLokiTurn(input: EnrichTurnInput): EnrichedLokiTurn {
  const maxSuggestions = input.maxSuggestions ?? 2;
  const parsed = parseScreenSuggestions(input.assistantText, NAVIGATOR_SCREENS);

  const normalizedRoute = input.currentRoute?.trim() || undefined;
  const filterCurrent = (href: string) => !normalizedRoute || href !== normalizedRoute;

  let screenSuggestions: LokiScreenSuggestion[] = parsed.suggestions
    .filter((s) => filterCurrent(s.href))
    .slice(0, maxSuggestions);

  if (screenSuggestions.length === 0) {
    const matched = matchScreensForQuery(
      NAVIGATOR_SCREENS,
      `${input.userMessage} ${parsed.cleanText}`,
      normalizedRoute,
      maxSuggestions,
    );
    screenSuggestions = matched
      .filter((m) => filterCurrent(m.href))
      .slice(0, maxSuggestions)
      .map((m) => {
        const def = SCREEN_BY_ID.get(m.id);
        return {
          id: m.id,
          label: m.label,
          href: m.href,
          reason: m.whenToUse,
          ...(def?.tabKind ? { tabKind: def.tabKind } : {}),
        };
      });
  }

  const modelTier = inferModelTier(input.modelName ?? undefined);
  const policy = tierPolicy(modelTier);

  return {
    cleanedText: parsed.cleanText || input.assistantText,
    screenSuggestions,
    modelTier,
    offerEscalation: policy.offerEscalation,
  };
}

/** Safely read validated `screenSuggestions` from a turn's `meta` or API response body. */
export function readScreenSuggestions(
  source: Record<string, unknown> | null | undefined,
): LokiScreenSuggestion[] {
  const raw = source?.screenSuggestions;
  if (!Array.isArray(raw)) return [];
  const out: LokiScreenSuggestion[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.id === "string" &&
      typeof rec.label === "string" &&
      typeof rec.href === "string" &&
      typeof rec.reason === "string" &&
      rec.href.startsWith("/")
    ) {
      out.push({
        id: rec.id,
        label: rec.label,
        href: rec.href,
        reason: rec.reason,
      });
    }
  }
  return out;
}

/** Safely read `modelTier` from a turn's `meta` or API response body. */
export function readModelTier(
  source: Record<string, unknown> | null | undefined,
): ModelTier | null {
  const tier = source?.modelTier;
  if (tier === "small" || tier === "standard" || tier === "frontier") return tier;
  return null;
}
