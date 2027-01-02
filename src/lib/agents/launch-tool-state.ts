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
import { limitName, quotaFromText } from "@/lib/quota-reading";
import { formatReset } from "@/lib/tool-state-label";
import { readQuota } from "@/lib/auto-mode/router";
import { tightestWindow, toolQuotaOf } from "./tool-limits";
import { BILLED_WORDS, billsByUse } from "./tool-order";
import { LAUNCH_TOOLS, type LaunchToolSpec } from "./launch-registry";
import { GEMINI_SIGN_IN } from "./provider-auth";
import { explicitlySignedOut } from "./provider-words";

const SWITCHABLE = new Set<string>(SWITCHABLE_AI_TOOLS);

export type LaunchToolState =
  | "ready"
  | "out_of_limit"
  | "turned_off"
  | "not_signed_in"
  | "not_installed"
  | "check_failed"
  | "not_reported"
  | "needs_g";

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
  modelDefault?: string | null;
  /** By id: what is new about it (lib/models/known-models). */
  modelNews?: Record<string, string>;
  /** By id: the name a person reads, "Opus 5.6 (latest)". */
  modelNames?: Record<string, string>;
  modelsReadAt: string | null;
  modelsUnavailable: string | null;
  supportsEffort: boolean;
  startable: boolean;
  /** Said before the start, with numbers, when the limit will not last (R86). */
  budget: string | null;
  /** Share of its tightest limit still left, 0 to 1; null when not read. */
  left?: number | null;
  /** It charges for each use on this machine. */
  billed?: boolean;
};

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

/** Installed, and out of a limit: which one, and when it is back (R70). */
function outOfLimit<T extends { resetAt: string | null }>(
  base: T,
  limit: string,
  resetsAt: number | null,
  timeZone: string | undefined,
) {
  const back = formatReset(resetsAt, timeZone);
  return {
    ...base,
    state: "out_of_limit" as const,
    reason: back ? `Out of ${limit}, back ${back}.` : `Out of ${limit}.`,
    action: "check_again" as const,
    actionLabel: "Check again",
    resetAt: back && resetsAt ? new Date(resetsAt).toISOString() : null,
    startable: false,
  };
}

export function launchToolState(input: {
  now?: number;
  spec: LaunchToolSpec;
  entry: ProviderInventoryEntry | null;
  reported: boolean;
  turnedOn: readonly string[];
  machineOnline: boolean;
  /** Tools with a live session on this machine: a running Claude is not out of limit. */
  liveTools?: readonly string[];
  /** The person's own zone, for the times it says. */
  timeZone?: string;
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
    modelDefault: entry?.modelDefault ?? null,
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
  // A tool with no sign-in check of its own leaves a login file behind after the
  // sign-in is gone; what it answered last is the truth then.
  const refused =
    spec.signInHow === "login-file" &&
    entry.probe?.ok === false &&
    explicitlySignedOut(entry.probe.detail);
  if (spec.id === "gemini" && (entry.auth === "none" || refused)) {
    return {
      ...base,
      state: "not_signed_in",
      reason: `Not signed in. ${GEMINI_SIGN_IN}`,
      action: "check_again",
      actionLabel: "Check again",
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
  const now = input.now ?? Date.now();
  const billed = billsByUse(entry);
  const cooldown = (entry.cooldownUntil ?? 0) > now;
  const quota = entry.limits || cooldown ? toolQuotaOf(entry, now) : null;
  // An old reading is not what is left now (the router's own rule).
  const left = quota && readQuota(quota, now).state === "known" ? quota.remaining : null;
  if (quota?.out) {
    return outOfLimit(
      base,
      limitName(entry.probe?.detail, tightestWindow(entry.limits, now)?.minutes),
      quota.resetsAt,
      input.timeZone,
    );
  }
  if (entry.probe && !entry.probe.ok && looksLikeAgentQuotaIssue(entry.probe.detail)) {
    // Read against when it was said: "resets 3am" means the 3am after it.
    const said = Date.parse(entry.probe.at);
    const resetAt = quotaFromText(
      entry.probe.detail,
      "probe",
      Number.isFinite(said) ? said : now,
    ).resetsAt;
    if (resetAt !== null && resetAt <= now) {
      return {
        ...base,
        ...(billed ? { billed } : {}),
        state: "ready",
        reason: "Its limit started again. Not checked since.",
        action: null,
        actionLabel: null,
        startable: true,
      };
    }
    return outOfLimit(base, limitName(entry.probe.detail), resetAt, input.timeZone);
  }
  if (entry.probe && !entry.probe.ok) {
    const when = formatReset(entry.probe.at, input.timeZone) ?? "at an unknown time";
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
    left,
    state: "ready",
    ...(billed ? { billed } : {}),
    reason: [
      spec.lastResort ? "Ready. Last resort: pick it yourself." : "Ready.",
      billed ? BILLED_WORDS : "",
    ]
      .filter(Boolean)
      .join(" "),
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
  timeZone?: string;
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
      timeZone: input.timeZone,
    }),
  );
}
