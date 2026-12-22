/**
 * One tool on one machine, as New session shows it.
 *
 * Pure: inventory row + account switches in, a state and the reason out.
 * Missing inventory is "not reported", never "not installed".
 */
import { accountOffWords, parkedWords } from "./turned-off";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import type { ProviderInventoryEntry } from "./provider-inventory";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";
import { toolBudgetAdvice } from "@/lib/budget-advice";
import { toolQuotaOf } from "./tool-limits";
import { LAUNCH_TOOLS, type LaunchToolSpec } from "./launch-registry";

const SWITCHABLE = new Set<string>(SWITCHABLE_AI_TOOLS);

export type LaunchToolState =
  | "ready"
  | "out_of_limit"
  | "turned_off"
  | "not_signed_in"
  | "not_installed"
  | "check_failed"
  | "not_reported";

export type LaunchToolAction = "turn_on" | "sign_in" | "check_again" | null;

export type LaunchToolView = {
  id: string;
  label: string;
  command: string;
  install: string;
  lastResort: boolean;
  accountSwitch: boolean;
  state: LaunchToolState;
  reason: string;
  action: LaunchToolAction;
  actionLabel: string | null;
  checkedAt: string | null;
  resetAt: string | null;
  models: string[];
  modelsReadAt: string | null;
  modelsUnavailable: string | null;
  supportsEffort: boolean;
  startable: boolean;
  /** Said before the start, with numbers, when the limit will not last (R86). */
  budget: string | null;
};

const RESET_RE =
  /(?:reset(?:s|ting)?|try again|available again|until)\s+(?:at\s+|after\s+|in\s+)?([0-9]{4}-[0-9]{2}-[0-9]{2}(?:[T ][0-9:.+-Z]+)?|[0-9]{1,2}:[0-9]{2}(?:\s*[A-Z]{2,4})?)/i;

/** A reset time named in the tool's own probe output. Null when none is named. */
export function resetTimeFromProbe(detail: string | null | undefined): string | null {
  if (!detail) return null;
  const iso = detail.match(/\b(20\d{2}-\d{2}-\d{2}T[0-9:.+-Z]+)\b/);
  if (iso?.[1] && Number.isFinite(Date.parse(iso[1]))) return new Date(iso[1]).toISOString();
  const named = detail.match(RESET_RE)?.[1]?.trim();
  return named || null;
}

function formatWhen(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  return new Date(t).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function modelsOf(
  spec: LaunchToolSpec,
  entry: ProviderInventoryEntry | null,
  reported: boolean,
): Pick<LaunchToolView, "models" | "modelsReadAt" | "modelsUnavailable"> {
  if (!reported) {
    return {
      models: [],
      modelsReadAt: null,
      modelsUnavailable: "This machine has not reported its AI tools yet.",
    };
  }
  if (spec.modelsHow === "none") {
    return {
      models: [],
      modelsReadAt: entry?.modelsReadAt ?? null,
      modelsUnavailable: `${spec.label} does not list its models.`,
    };
  }
  const models = entry?.models?.filter(Boolean) ?? [];
  if (models.length) {
    return {
      models,
      modelsReadAt: entry?.modelsReadAt ?? entry?.probe?.at ?? null,
      modelsUnavailable: null,
    };
  }
  const how =
    spec.modelsHow === "cli-models"
      ? `${spec.command} models`
      : spec.modelsHow === "cli-help"
        ? `${spec.command} --help`
        : `${spec.label}'s own config`;
  return {
    models: [],
    modelsReadAt: entry?.modelsReadAt ?? null,
    modelsUnavailable: `${spec.label} did not report a model list (${how}).`,
  };
}

export function launchToolState(input: {
  spec: LaunchToolSpec;
  entry: ProviderInventoryEntry | null;
  reported: boolean;
  turnedOn: readonly string[];
  machineOnline: boolean;
  /** Tools with a live session on this machine: a running Claude is not out of limit. */
  liveTools?: readonly string[];
}): LaunchToolView {
  const { spec, entry, reported, turnedOn, machineOnline } = input;
  const live = (input.liveTools ?? []).includes(spec.id);
  const models = modelsOf(spec, entry, reported);
  const base = {
    id: spec.id,
    label: spec.label,
    command: spec.command,
    install: spec.install,
    lastResort: spec.lastResort,
    accountSwitch: spec.accountSwitch,
    checkedAt: entry?.probe?.at ?? null,
    resetAt: null as string | null,
    supportsEffort: spec.supportsEffort,
    budget: null as string | null,
    ...models,
  };

  if (!machineOnline) {
    return {
      ...base,
      state: "not_reported",
      reason: "This machine is offline.",
      action: null,
      actionLabel: null,
      startable: false,
    };
  }
  if (!reported) {
    return {
      ...base,
      state: "not_reported",
      reason: "This machine has not reported its AI tools yet.",
      action: "check_again",
      actionLabel: "Check again",
      startable: false,
    };
  }
  if (SWITCHABLE.has(spec.id) && !turnedOn.includes(spec.id)) {
    return {
      ...base,
      state: "turned_off",
      reason: accountOffWords(spec.accountSwitch),
      action: "turn_on",
      actionLabel: "Turn on",
      startable: false,
    };
  }
  if (entry?.disabled && !entry.installed && !live) {
    return {
      ...base,
      state: "turned_off",
      reason: parkedWords(entry.disabledNote),
      action: null,
      actionLabel: null,
      startable: false,
    };
  }
  if (!entry || !entry.installed) {
    return {
      ...base,
      state: "not_installed",
      reason: `Not installed. ${spec.install}`,
      action: null,
      actionLabel: null,
      startable: false,
    };
  }
  if (entry.auth === "none") {
    return {
      ...base,
      state: "not_signed_in",
      reason: "Not signed in.",
      action: "sign_in",
      actionLabel: "Sign in",
      startable: false,
    };
  }
  const quota = entry.limits ? toolQuotaOf(entry, Date.now()) : null;
  // It answered after that reading (extra credits, say): it can be started.
  const answeredSince =
    entry.probe?.ok === true && Date.parse(entry.probe.at) > (quota?.readAt ?? Infinity);
  if (quota?.out && !live && !answeredSince) {
    const resetAt = quota.resetsAt ? new Date(quota.resetsAt).toISOString() : null;
    return {
      ...base,
      state: "out_of_limit",
      reason: resetAt ? `Out of limit until ${formatWhen(resetAt)}.` : "Out of limit.",
      action: "check_again",
      actionLabel: "Check again",
      resetAt,
      startable: false,
    };
  }
  if (entry.probe && !entry.probe.ok && looksLikeAgentQuotaIssue(entry.probe.detail) && !live) {
    const resetAt = resetTimeFromProbe(entry.probe.detail);
    return {
      ...base,
      state: "out_of_limit",
      reason: resetAt ? `Out of limit until ${resetAt}.` : "Out of limit.",
      action: "check_again",
      actionLabel: "Check again",
      resetAt,
      startable: false,
    };
  }
  if (entry.probe && !entry.probe.ok) {
    const when = entry.probe.at ? formatWhen(entry.probe.at) : "an unknown time";
    return {
      ...base,
      state: "check_failed",
      reason: `Check failed (${when}).`,
      action: "check_again",
      actionLabel: "Check again",
      startable: false,
    };
  }
  const budget = entry.limits
    ? toolBudgetAdvice(entry, spec.label, entry.modelDefault ?? null, Date.now())
    : null;
  return {
    ...base,
    budget: budget?.kind === "warn" ? budget.line : null,
    state: "ready",
    reason: spec.lastResort ? "Ready. Last resort: pick it yourself." : "Ready.",
    action: null,
    actionLabel: null,
    startable: true,
  };
}

export function launchToolsForMachine(input: {
  inventory: readonly ProviderInventoryEntry[] | null | undefined;
  turnedOn: readonly string[];
  machineOnline: boolean;
  liveTools?: readonly string[];
}): LaunchToolView[] {
  const reported = Array.isArray(input.inventory);
  return LAUNCH_TOOLS.map((spec) =>
    launchToolState({
      spec,
      entry: input.inventory?.find((e) => e.id === spec.id) ?? null,
      reported,
      turnedOn: input.turnedOn,
      machineOnline: input.machineOnline,
      liveTools: input.liveTools,
    }),
  );
}
