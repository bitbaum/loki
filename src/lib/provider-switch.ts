/**
 * "Try a provider that still has quota" — the whole decision, as pure functions.
 *
 * ── THE PROBLEM THIS SOLVES ─────────────────────────────────────────────────
 *
 * When the agent building a project hits a rate limit, the operator already
 * owns a way out: four other agent CLIs, most of them with untouched quota. The
 * cost of taking it was the problem. The only chooser lived in the Terminal
 * right rail, it offered every agent in a fixed order whether or not the
 * connected builder had it installed, and taking it swapped the live PTY
 * without recording the choice — so the next dispatch went straight back to the
 * agent that had just run out.
 *
 * So: one ranking, three inputs, used by every surface that can show a blocked
 * run (Feedback row, Control inbox, Terminal rail).
 *
 * ── WHAT COUNTS AS "CAN ACTUALLY ANSWER" ────────────────────────────────────
 *
 * Two pieces of evidence, both observed rather than polled:
 *
 *   1. INSTALLED — the connected builder's capability report
 *      (`runtime_snapshots.installed_agents`). An agent the builder never
 *      reported cannot be launched there, so offering it is offering a button
 *      that quits a working CLI to start a binary that is not present.
 *
 *   2. SPENT — a recent run on that agent that died with capacity language
 *      (`orchestration_runs.adapter` + payload error, read through
 *      `looksLikeAgentCapacityIssue`). This is the agent-CLI equivalent of the
 *      rate-limit headers `provider_quota` records: evidence from a call we
 *      were making anyway, never a probe that spends quota to measure quota.
 *
 * `provider_quota` itself is deliberately NOT an input. That table meters the
 * ai-kit INFERENCE chain (groq, openrouter) that answers Loki's own chat and
 * form-assist calls. Claude Code and Codex are not links in that chain, and
 * wiring a groq counter into a Claude Code chooser would have been a number
 * that looks like evidence and is about a different system.
 *
 * ── ABSENT IS NOT EMPTY ─────────────────────────────────────────────────────
 *
 * The same three-state rule `provider_quota` is built on: an agent the builder
 * said nothing about is UNKNOWN, and unknown reads as usable. A control plane
 * with no runner connected knows nothing about anything, and drawing that as
 * "every provider is unavailable" would disable the one control the operator
 * came for. Only an explicit report excludes an agent — exactly the rule
 * `AgentSwitcherPopover` already holds for its disabled rows.
 */
import {
  QUOTA_ALTERNATIVE_AGENTS,
  isQuotaAlternativeId,
  providerLabel,
  type QuotaAlternativeId,
} from "@/config/quota-alternatives";
import {
  AGENT_FALLBACK_ORDER,
  looksLikeAgentNoAnswer,
} from "@/lib/agent-resolution";
import {
  formatRecoveryCountdown,
  isCoolingDown,
  limitKind,
  parseAgentCooldown,
  type RunnerCooldownState,
} from "@/lib/agent-cooldown";
import { timeAgo } from "@/lib/dates";
import { CLAUDE_FAILOVER_ORDER } from "@/lib/claude-failover";

/** How long a capacity wall with no recovery clock keeps a provider out. */
export const PROVIDER_SPENT_WINDOW_MS = 60 * 60 * 1000;

/**
 * How far back a weekly limit is still evidence. A wall that names a week
 * and no clock must not expire after the one-hour fallback: that fallback
 * is for "quota exceeded" with no duration, not for a weekly reset.
 */
export const SPENT_LOOKBACK_MS = 8 * 24 * 60 * 60 * 1000;

const WEEKLY_RE = /\bweekly\b/i;

/**
 * WHY a provider cannot answer — typed, not just prose.
 *
 * The chooser prints a short suffix beside a disabled row, and "not installed"
 * was hardcoded there. A provider that is installed and merely out of quota
 * would then have read "(not installed)" beside a sentence saying it hit a
 * limit — two different claims about the same agent, one of them false.
 */
export type ProviderBlock = "not-installed" | "not-signed-in" | "spent";

/**
 * What one builder's provider inventory says about an agent it did NOT list
 * as installed. The pusher drops an agent with no credential from
 * `installedAgents`, so "not in the list" covered two different facts: the
 * CLI is absent, or it is there and signed out. On 2026-12-07 the cloud
 * runner had codex-cli 0.174.0 at ~/.local/bin/codex and the chooser said
 * "Codex is not installed", while the fix was a sign-in (DLE-27).
 */
export type InventoryFact = {
  installed: boolean;
  auth?: string | null;
  nextAction?: string | null;
};

/**
 * Where the `installed` evidence came from, as a sentence.
 *
 * A capability claim with no machine and no timestamp reads as "true now,
 * everywhere", and it is neither: `installed` is one builder's report, pushed
 * on a ~5 minute heartbeat. The chooser disables rows on the strength of it, so
 * the operator is owed which computer answered and when — especially when the
 * answer is that none has, which must read as UNKNOWN rather than as "nothing
 * is installed".
 *
 * `channel` null means no project was named, so the list is the union across
 * this user's builders rather than any single machine.
 */
// No injectable `now`: the relative phrasing comes from `timeAgo`, which is the
// single place that appends "ago" (its own doc warns that re-deriving the ladder
// is how the "now ago" bug came back). Taking a clock this function then ignored
// is worse than taking none — the tests below pin the machine name and the
// unknown sentence, which is what this decides.
export function describeProviderEvidence(
  evidence: { channel?: string | null; observedAt?: string | null } | null | undefined,
  installedKnown: boolean,
): string {
  if (!installedKnown) {
    return "No runner has reported what it has installed, so availability here is unknown, not empty.";
  }
  const where = !evidence?.channel
    ? "across your runners"
    : evidence.channel === "local"
      ? "on This computer (Fleet Runner)"
      : "on the cloud runner";
  const at = evidence?.observedAt ? Date.parse(evidence.observedAt) : NaN;
  const when = Number.isFinite(at) ? `, ${timeAgo(at)}` : "";
  return `Installed list as observed ${where}${when}.`;
}

export const PROVIDER_BLOCK_NOTE: Record<ProviderBlock, string> = {
  "not-installed": "not installed",
  "not-signed-in": "not signed in",
  // Covers both kinds of evidence spentProviders reads: a named limit, and an
  // agent that opened and never answered. The row's own reason says which.
  spent: "not answering",
};

export type ProviderOption = {
  id: QuotaAlternativeId;
  label: string;
  /** Offer it as a one-tap switch. False rows still render, disabled, with why. */
  usable: boolean;
  /** Why this one cannot answer. Null when it can. */
  reason: string | null;
  /** Which kind of "cannot". Null when usable. */
  block: ProviderBlock | null;
};

/**
 * The operator's order, repaired.
 *
 * Saved order wins, unknown ids are dropped, and every agent the operator did
 * not rank is appended in default order rather than disappearing — a provider
 * missing from the chooser because it was missing from a preference list is
 * the same invisible dead end this whole feature exists to remove.
 */
export function preferredProviderOrder(
  saved: readonly string[] | null | undefined,
): QuotaAlternativeId[] {
  const ranked: QuotaAlternativeId[] = [];
  for (const id of saved ?? []) {
    if (isQuotaAlternativeId(id) && !ranked.includes(id)) ranked.push(id);
  }
  for (const id of AGENT_FALLBACK_ORDER) {
    if (!ranked.includes(id)) ranked.push(id);
  }
  return ranked;
}

/** Parse/serialize the stored order. One column, comma separated, ids only. */
export function parseProviderOrder(stored: string | null | undefined): QuotaAlternativeId[] | null {
  if (!stored?.trim()) return null;
  const ids = stored
    .split(",")
    .map((s) => s.trim())
    .filter(isQuotaAlternativeId);
  return ids.length ? [...new Set(ids)] : null;
}

export function serializeProviderOrder(order: readonly string[]): string | null {
  const ids = order.filter(isQuotaAlternativeId);
  return ids.length ? [...new Set(ids)].join(",") : null;
}

export type ProviderRankInput = {
  /** The agent that just hit the wall. Excluded — switching to yourself is not a switch. */
  current?: string | null;
  /** The operator's preferred order (already parsed). Null = default order. */
  order?: readonly string[] | null;
  /**
   * Agent ids the connected builder reported installed. `null` or empty means
   * NOTHING WAS REPORTED, which is unknown, not unavailable — see the header.
   */
  installed?: readonly string[] | null;
  /** id → why it is spent, from `spentProviders`. */
  spent?: Readonly<Record<string, string>>;
  /** id → the builder's own inventory entry, to say WHY one is not listed. */
  inventory?: Readonly<Record<string, InventoryFact>>;
  /** Which builder, for the sentence ("the cloud runner"). */
  where?: string;
};

/**
 * Every provider the operator could switch to, best first.
 *
 * Usable ones come first in the operator's order, then the ones that cannot
 * answer — also in that order, and never hidden. A provider silently missing
 * from the list is indistinguishable from a provider that does not exist, and
 * the operator's next question after "why is Codex not offered?" cannot be
 * answered by a list that omits it.
 */
export function rankProviders(input: ProviderRankInput): ProviderOption[] {
  const order = preferredProviderOrder(input.order);
  const current = (input.current ?? "").toLowerCase();
  const reported = input.installed && input.installed.length > 0 ? new Set(input.installed) : null;
  const spent = input.spent ?? {};

  const options = order
    .filter((id) => id !== current)
    .map((id): ProviderOption => {
      if (reported && !reported.has(id)) {
        const fact = input.inventory?.[id];
        if (fact?.installed && (fact.auth ?? "none") === "none") {
          const where = input.where ?? "the connected runner";
          return {
            id,
            label: providerLabel(id),
            usable: false,
            reason:
              `${providerLabel(id)} is installed on ${where} but not signed in` +
              (fact.nextAction ? ` — ${fact.nextAction}.` : "."),
            block: "not-signed-in",
          };
        }
        return {
          id,
          label: providerLabel(id),
          usable: false,
          reason: `${providerLabel(id)} is not installed on the connected runner.`,
          block: "not-installed",
        };
      }
      const spentReason = spent[id];
      if (spentReason) {
        return {
          id,
          label: providerLabel(id),
          usable: false,
          reason: spentReason,
          block: "spent",
        };
      }
      return { id, label: providerLabel(id), usable: true, reason: null, block: null };
    });

  return [...options.filter((o) => o.usable), ...options.filter((o) => !o.usable)];
}

/** The one-tap target: the first provider in the operator's order that can answer. */
export function nextProvider(options: readonly ProviderOption[]): ProviderOption | null {
  return options.find((o) => o.usable) ?? null;
}

/**
 * The alternatives after Claude hits its usage limit: Codex, then Gemini,
 * in that order, taken from the chooser's own rows so "not signed in" and
 * "spent" still apply. Grok and Cursor are dropped even if the operator
 * ranked them first (DLE-27).
 */
export function optionsAfterClaudeLimit(options: readonly ProviderOption[]): ProviderOption[] {
  const byId = new Map(options.map((o) => [o.id, o]));
  return CLAUDE_FAILOVER_ORDER.flatMap((id) => {
    const o = byId.get(id);
    return o ? [o] : [];
  });
}

/** Why a run went to another agent than the one it was meant for. */
export type RerouteWhy = "spent" | "not-installed" | "picked";

export type DispatchAgentChoice =
  | { agent: string; rerouted: null }
  | { agent: string; rerouted: { from: string; because: string; why: RerouteWhy } };

/**
 * Which agent a NEW dispatch should start, given what Loki has observed.
 *
 * Everything above answers "who else could do this" for a run that has
 * already failed — the chooser is offered AFTER the wall. Nothing asked it
 * before a dispatch, so Loki sent new work straight into an agent it had just
 * watched run out: on 2026-09-25 Cursor refused a loki run at 10:13:46 ("usage
 * limit is exhausted"), and nine seconds later the next Implement launched
 * Cursor again, sat silent for ten minutes and ended "Needs you".
 *
 * So: when the preferred agent is SPENT — a capacity refusal inside
 * PROVIDER_SPENT_WINDOW_MS, never a probe — and the operator's own ranking
 * has a provider that can answer, start that one instead and say why. When
 * nothing better can answer, keep the preferred agent: the evidence may be
 * stale, and refusing outright would trade a possible run for a certain none.
 *
 * Deliberately NOT a preference change. The operator chose that agent; a spent
 * quota is a passing state, and the next dispatch after it recovers should go
 * back to it. (An explicit switch in the chooser still persists — that one is
 * the operator deciding, this is Loki not walking into a known wall.)
 */
export function routeAroundSpent(input: {
  preferred: string;
  /** id → why it is spent, from `spentProviders`. */
  spent: Readonly<Record<string, string>>;
  /** `rankProviders` output with `current` = the preferred agent. */
  options: readonly ProviderOption[];
  /**
   * Why the preferred agent cannot even start on the builder this would go to
   * (`ProviderChoice.currentMissing`). A missing binary is a stronger wall
   * than a spent quota: the builder refuses it in a second, every time. On
   * 2026-10-20 a report filed from Loki's own page went to Grok on the cloud
   * builder, which has only Claude Code, and the Watch page's first words were
   * "Grok is not installed on the cloud builder, so nothing was started".
   */
  notInstalled?: string | null;
}): DispatchAgentChoice {
  const spentBecause = input.spent[input.preferred];
  const because = input.notInstalled ?? spentBecause;
  if (!because) return { agent: input.preferred, rerouted: null };
  // Claude's limit is shared. The next unnamed (or auto) dispatch must not
  // follow the operator's ranking here: that list can put Grok first, and
  // G's rule is never Grok after Claude is exhausted (DLE-27). A missing
  // binary is not a limit, so that path keeps the ordinary ranking.
  const options =
    input.preferred === "claude" && !input.notInstalled && spentBecause
      ? optionsAfterClaudeLimit(input.options)
      : input.options;
  const next = nextProvider(options);
  if (!next || next.id === input.preferred) return { agent: input.preferred, rerouted: null };
  return {
    agent: next.id,
    rerouted: {
      from: input.preferred,
      because,
      why: input.notInstalled ? "not-installed" : "spent",
    },
  };
}

/**
 * Which agent this project would run on right now — the one to EXCLUDE.
 *
 * Not simply `agentPref`. A project that has never had a preference set still
 * dispatches, on the default adapter, and reading "current" as null there let
 * the chooser cheerfully offer Claude Code as the way out of a Claude Code rate
 * limit. So: what it last actually ran on, else what it would be told to run
 * on, else the fleet default.
 */
export function currentProviderFor(input: {
  agentPref?: string | null;
  /** Freshest-first runs for THIS project, as listRecentRuns returns them. */
  projectRuns?: readonly { adapter: string }[];
  defaultAdapter: string;
}): string {
  const lastRun = input.projectRuns?.find((r) => isQuotaAlternativeId(r.adapter))?.adapter;
  if (lastRun) return lastRun;
  if (input.agentPref && isQuotaAlternativeId(input.agentPref)) return input.agentPref;
  return input.defaultAdapter;
}

export type ProviderRunEvidence = {
  adapter: string;
  error?: string | null;
  startedAt: Date | string;
  /** "success" once the run closed done. A provider that answered since its
   *  wall is not spent any more. */
  outcome?: string | null;
};

/**
 * Providers that could not answer inside the window, and when.
 *
 * Reads runs we already record. Two kinds of failure count: a capacity wall,
 * and an agent that opened, took the prompt and never produced a word — the
 * second names no limit but is the same evidence that this agent cannot
 * answer right now, and ignoring it sent Loki's automatic retry straight back
 * to the silent agent (Petvity, 2026-09-28, twice in a row). A run that failed
 * for any OTHER reason is not evidence about the provider and must not remove
 * it — "Codex crashed on a bad path once" is not "Codex cannot answer".
 */
/**
 * Why this run still keeps its provider out, or null when it does not.
 * A parsed recovery time outranks the one-hour window. Context exhaustion
 * and a missing runner are not engine cooldowns.
 */
function spentReason(
  adapter: string,
  error: string,
  at: number,
  nowMs: number,
  windowMs: number,
): string | null {
  if (!Number.isFinite(at)) return null;
  const kind = limitKind(error);
  if (kind === "context" || kind === "runner") return null;
  const noAnswer = looksLikeAgentNoAnswer(error);
  if (kind !== "usage" && !noAnswer) return null;
  if (kind === "usage") {
    const parsed = parseAgentCooldown(adapter, error, at);
    if (parsed?.recoversAt != null) {
      if (parsed.recoversAt <= nowMs) return null;
      const countdown = formatRecoveryCountdown(parsed, nowMs);
      return `${providerLabel(adapter)} hit a limit — ${countdown}.`;
    }
    const horizon = WEEKLY_RE.test(error) ? SPENT_LOOKBACK_MS : windowMs;
    if (nowMs - at > horizon) return null;
    return `${providerLabel(adapter)} hit a limit ${minutesAgo(nowMs - at)} — it may still be spent.`;
  }
  if (nowMs - at > windowMs) return null;
  return `${providerLabel(adapter)} opened but never answered ${minutesAgo(nowMs - at)} — it may still be stuck.`;
}

export function spentProviders(
  runs: readonly ProviderRunEvidence[],
  nowMs: number = Date.now(),
  windowMs: number = PROVIDER_SPENT_WINDOW_MS,
): Record<string, string> {
  const out: Record<string, string> = {};
  // Newest first decides: a provider that finished a run AFTER its last wall
  // has answered since, so the wall is history (2026-11-12: Claude stayed
  // "spent" for an hour after it had finished the next task).
  const answered = new Set<string>();
  const sorted = [...runs].sort((a, b) => toMs(b.startedAt) - toMs(a.startedAt));
  for (const run of sorted) {
    if (!isQuotaAlternativeId(run.adapter)) continue;
    if (out[run.adapter] || answered.has(run.adapter)) continue;
    if (run.outcome === "success") {
      answered.add(run.adapter);
      continue;
    }
    const error = run.error?.trim();
    if (!error) continue;
    const reason = spentReason(run.adapter, error, toMs(run.startedAt), nowMs, windowMs);
    if (reason) out[run.adapter] = reason;
  }
  return out;
}

/**
 * Next installed engine that is not cooling down, using the same ranking as
 * the chooser. When every alternative is cooling, the one that recovers
 * soonest — so a weekly wall is not treated as "ready in an hour".
 */
export function resolveNextReadyAgent(
  currentAgent: string | null | undefined,
  availableIds: readonly string[],
  cooldowns: Readonly<Record<string, RunnerCooldownState | undefined>>,
  order: readonly string[] = AGENT_FALLBACK_ORDER,
  nowMs: number = Date.now(),
): { agentId: string; allCoolingDown: boolean } | null {
  const current = (currentAgent ?? "").toLowerCase();
  const available = availableIds.filter(isQuotaAlternativeId);
  const candidates = preferredProviderOrder(order).filter(
    (id) => available.includes(id) && id !== current,
  );
  if (candidates.length === 0) return null;

  const spent: Record<string, string> = {};
  for (const id of candidates) {
    const cooldown = cooldowns[id];
    if (isCoolingDown(cooldown, nowMs)) spent[id] = cooldown?.reason ?? "cooling down";
  }
  const next = nextProvider(
    rankProviders({
      current,
      order,
      installed: available,
      spent,
    }),
  );
  if (next && candidates.includes(next.id)) {
    return { agentId: next.id, allCoolingDown: false };
  }
  const sorted = [...candidates].sort((a, b) => {
    const aAt = cooldowns[a]?.recoversAt ?? Number.POSITIVE_INFINITY;
    const bAt = cooldowns[b]?.recoversAt ?? Number.POSITIVE_INFINITY;
    return aAt - bAt;
  });
  return { agentId: sorted[0]!, allCoolingDown: true };
}

function toMs(at: Date | string): number {
  const ms = at instanceof Date ? at.getTime() : Date.parse(at);
  return Number.isFinite(ms) ? ms : 0;
}

function minutesAgo(deltaMs: number): string {
  const mins = Math.max(1, Math.round(deltaMs / 60_000));
  if (mins < 60) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

/** Every provider id a chooser may name — for API validation. */
export const PROVIDER_IDS: readonly QuotaAlternativeId[] = QUOTA_ALTERNATIVE_AGENTS.map(
  (a) => a.id,
);
