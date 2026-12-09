"use client";

import { useState } from "react";
import { ArrowRight, Check, Clock, Loader2, Repeat2 } from "lucide-react";
import { useClipboard } from "@/hooks/use-clipboard";
import { cn } from "@/lib/utils";
import { splitSessionItems } from "@/lib/session-content";
import type { ProjectState } from "@/lib/control-types";
import type { AgentEntry } from "./agent-switcher-popover";
import {
  formatRecoveryCountdown,
  isCoolingDown,
  type RunnerCooldownState,
} from "@/lib/agent-cooldown";
import {
  envelopeFromProject,
  formatContinuationBrief,
  SWITCH_REASONS,
  SWITCH_REASON_LABELS,
  type SwitchReason,
} from "@/lib/session-handoff";
import copy from "@/config/session-handoff-copy.json";

export type SessionHandoffData = {
  next: string[];
  inProgress: string[];
  completed: string[];
  facts: string[];
};

export function buildSessionHandoffFromProjectSession(
  session: ProjectState["session"],
): SessionHandoffData | null {
  if (!session) return null;
  return compactHandoff({
    next: session.next ? splitSessionItems(session.next) : [],
    inProgress: [],
    completed: session.done ? splitSessionItems(session.done) : [],
    facts: buildFactRows({
      tests: session.tests,
      todos: session.todos,
      health: session.health,
    }),
  });
}

function buildFactRows(values: { tests?: string; todos?: string; health?: string }): string[] {
  return [
    values.tests && `${copy.factLabels.tests}: ${values.tests}`,
    values.todos && `${copy.factLabels.todos}: ${values.todos}`,
    values.health && `${copy.factLabels.health}: ${values.health}`,
  ].filter(Boolean) as string[];
}

function compactHandoff(data: SessionHandoffData): SessionHandoffData | null {
  const cleaned = {
    next: data.next.map((item) => item.trim()).filter(Boolean),
    inProgress: data.inProgress.map((item) => item.trim()).filter(Boolean),
    completed: data.completed.map((item) => item.trim()).filter(Boolean),
    facts: data.facts.map((item) => item.trim()).filter(Boolean),
  };

  if (
    cleaned.next.length === 0 &&
    cleaned.inProgress.length === 0 &&
    cleaned.completed.length === 0 &&
    cleaned.facts.length === 0
  ) {
    return null;
  }

  return cleaned;
}

/** Export the existing saved summary without silently including other project data. */
type HandoffContext = Pick<ProjectState, "tab" | "git"> &
  Partial<Pick<ProjectState, "builderChannel">>;

export function formatSessionHandoff(data: SessionHandoffData, context?: HandoffContext): string {
  const sections = [
    [copy.next, data.next],
    [copy.inProgress, data.inProgress],
    [copy.completed, data.completed],
    [copy.facts, data.facts],
  ] as const;
  return [
    `# ${copy.title}`,
    ...(context?.tab ? ["", `Project: ${context.tab}`] : []),
    ...(context?.git?.branch ? [`Branch: ${context.git.branch}`] : []),
    ...(context?.git?.recentCommits[0]
      ? [`Latest observed commit: ${context.git.recentCommits[0]}`]
      : []),
    ...sections.flatMap(([label, rows]) =>
      rows.length ? ["", `## ${label}`, "", ...rows.map((row) => `- ${row}`)] : [],
    ),
  ].join("\n");
}

function BulletList({
  items,
  kind,
}: {
  items: string[];
  kind: "next" | "inProgress" | "completed";
}) {
  const iconClass =
    kind === "completed"
      ? "text-status-positive"
      : kind === "inProgress"
        ? "text-status-warning"
        : "text-accent-text";
  const textClass = kind === "next" ? "text-text-primary" : "text-text-secondary";

  return (
    <div className="space-y-2.5">
      {items.map((item, i) => (
        <div key={`${kind}-${i}`} className="flex gap-3">
          {kind === "completed" ? (
            <Check className={cn("mt-0.5 h-4 w-4 shrink-0", iconClass)} />
          ) : kind === "inProgress" ? (
            <span className={cn("mt-2 h-2 w-2 shrink-0 rounded-full bg-current", iconClass)} />
          ) : (
            <ArrowRight className={cn("mt-0.5 h-4 w-4 shrink-0", iconClass)} />
          )}
          <p className={cn("select-text text-base leading-relaxed", textClass)}>{item}</p>
        </div>
      ))}
    </div>
  );
}

export function SessionHandoff({
  data,
  context,
  surface = "section",
  microLabels = false,
  availableAgents,
  activeAgentId,
  cooldowns,
  onHandoffToAgent,
}: {
  data: SessionHandoffData | null;
  context?: HandoffContext;
  surface?: "section" | "panel" | "plain";
  microLabels?: boolean;
  availableAgents?: AgentEntry[];
  activeAgentId?: string | null;
  cooldowns?: Readonly<Record<string, RunnerCooldownState | undefined>>;
  onHandoffToAgent?: (
    agentId: string,
    brief: string,
    reason: SwitchReason,
  ) => Promise<void> | void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [selectedAgent, setSelectedAgent] = useState<string>("");
  const [reason, setReason] = useState<SwitchReason>("capacity_limit");
  const [submitting, setSubmitting] = useState(false);
  const { copy: copyHandoff, copied } = useClipboard();
  if (!data) return null;

  const switchCandidates = (availableAgents ?? []).filter(
    (a) => a.id !== activeAgentId && a.available !== false,
  );
  const canHandOff = Boolean(onHandoffToAgent && switchCandidates.length > 0);
  const targetAgentId =
    selectedAgent && switchCandidates.some((a) => a.id === selectedAgent)
      ? selectedAgent
      : (switchCandidates.find((a) => !isCoolingDown(cooldowns?.[a.id]))?.id ??
        switchCandidates[0]?.id ??
        "");

  const structuredBrief = formatContinuationBrief(
    data,
    context
      ? envelopeFromProject(
          { tab: context.tab, git: context.git, builderChannel: context.builderChannel },
          {
            fromAgent: activeAgentId ?? null,
            toAgent: targetAgentId || null,
            reason,
          },
        )
      : { fromAgent: activeAgentId ?? null, toAgent: targetAgentId || null, reason },
  );

  const handleDispatchHandoff = async () => {
    if (!onHandoffToAgent || !targetAgentId || submitting) return;
    setSubmitting(true);
    try {
      await onHandoffToAgent(targetAgentId, structuredBrief, reason);
      setHandoffOpen(false);
    } finally {
      setSubmitting(false);
    }
  };

  const needsExpand =
    data.next.length > 1 ||
    data.inProgress.length > 0 ||
    data.completed.length > 0 ||
    data.facts.length > 0;
  const preview = data.next[0] ?? data.completed[0] ?? data.inProgress[0] ?? data.facts[0] ?? "";
  const shellClass =
    surface === "panel"
      ? "ui-panel rounded-2xl p-5 space-y-4"
      : surface === "plain"
        ? "space-y-4"
        : "ui-card-section space-y-5";
  const labelClass = cn("ui-kicker text-accent-text", microLabels && "text-micro");

  const handoffPanel = handoffOpen && canHandOff && (
    <div className="space-y-3 rounded-xl border border-border-default bg-surface-overlay p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-primary">Preview &amp; hand off</p>
        <button
          type="button"
          onClick={() => setHandoffOpen(false)}
          className="text-xs text-text-muted hover:text-text-secondary"
        >
          Close
        </button>
      </div>

      <div className="space-y-1.5">
        <p className="text-micro text-text-muted">Next runner</p>
        <div className="flex flex-wrap gap-1.5">
          {switchCandidates.map((agent) => {
            const cd = cooldowns?.[agent.id];
            const cooling = isCoolingDown(cd);
            const countdown = cooling ? formatRecoveryCountdown(cd) : null;
            const active = targetAgentId === agent.id;
            return (
              <button
                key={agent.id}
                type="button"
                onClick={() => setSelectedAgent(agent.id)}
                className={cn(
                  "inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs transition-colors",
                  active
                    ? "border-accent-primary bg-accent-primary/10 text-accent-text"
                    : "border-border-subtle bg-surface-base text-text-secondary hover:bg-surface-raised",
                )}
              >
                <span>{agent.label}</span>
                {countdown && (
                  <span className="inline-flex items-center gap-0.5 text-micro text-status-warning">
                    <Clock className="h-3 w-3" />
                    {countdown}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-micro text-text-muted">Reason</p>
        <div className="flex flex-wrap gap-1.5">
          {SWITCH_REASONS.map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setReason(r)}
              className={cn(
                "min-h-7 rounded-md border px-2 py-0.5 text-micro transition-colors",
                reason === r
                  ? "border-accent-primary bg-accent-primary/10 text-accent-text"
                  : "border-border-subtle text-text-muted hover:text-text-secondary",
              )}
            >
              {SWITCH_REASON_LABELS[r]}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <p className="text-micro text-text-muted">Brief sent to incoming runner</p>
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap rounded-lg border border-border-subtle bg-surface-base p-2.5 font-mono text-micro leading-relaxed text-text-secondary">
          {structuredBrief}
        </pre>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => copyHandoff(structuredBrief)}
          className="ui-btn-ghost ui-btn-xs"
        >
          {copied ? copy.copied : copy.copy}
        </button>
        <button
          type="button"
          disabled={!targetAgentId || submitting}
          onClick={() => void handleDispatchHandoff()}
          className="ui-btn-secondary gap-1.5 text-xs disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Handing off…
            </>
          ) : (
            <>
              <Repeat2 className="h-3.5 w-3.5" />
              Switch &amp; hand off
            </>
          )}
        </button>
      </div>
    </div>
  );

  if (!expanded) {
    return (
      <div className={shellClass}>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className={labelClass}>{copy.title}</p>
            <div className="flex flex-wrap items-center justify-end gap-x-3">
              {canHandOff && (
                <button
                  type="button"
                  onClick={() => setHandoffOpen((v) => !v)}
                  className="min-h-11 shrink-0 text-sm text-accent-text underline underline-offset-4"
                >
                  Hand off
                </button>
              )}
              {needsExpand ? (
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  className="min-h-11 shrink-0 text-sm text-text-muted hover:text-text-secondary"
                >
                  {copy.details}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => copyHandoff(formatSessionHandoff(data, context))}
                  className="min-h-11 shrink-0 text-sm text-text-primary underline underline-offset-4"
                >
                  {copied ? copy.copied : copy.copy}
                </button>
              )}
            </div>
          </div>
          <div className="flex min-w-0 gap-3">
            <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-accent-text" />
            <p className="select-text text-base leading-relaxed text-text-primary">{preview}</p>
          </div>
          {handoffPanel}
        </div>
      </div>
    );
  }

  return (
    <div className={shellClass}>
      <div className="flex items-center justify-between">
        <span className={labelClass}>{copy.title}</span>
        <div className="flex flex-wrap items-center justify-end gap-x-3">
          {canHandOff && (
            <button
              type="button"
              onClick={() => setHandoffOpen((v) => !v)}
              className="min-h-11 text-sm text-accent-text underline underline-offset-4"
            >
              Hand off
            </button>
          )}
          <button
            type="button"
            onClick={() => copyHandoff(formatSessionHandoff(data, context))}
            className="min-h-11 text-sm text-text-primary underline underline-offset-4"
          >
            {copied ? copy.copied : copy.copy}
          </button>
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="min-h-11 text-sm text-text-muted transition-colors hover:text-text-secondary"
          >
            {copy.collapse}
          </button>
        </div>
      </div>
      {handoffPanel}
      {data.next.length > 0 && (
        <div className="space-y-2.5">
          <p className={cn("ui-kicker", microLabels && "text-micro")}>{copy.next}</p>
          <BulletList items={data.next} kind="next" />
        </div>
      )}
      {data.inProgress.length > 0 && (
        <div className="space-y-2.5">
          <p className={cn("ui-kicker text-status-warning", microLabels && "text-micro")}>
            {copy.inProgress}
          </p>
          <BulletList items={data.inProgress} kind="inProgress" />
        </div>
      )}
      {data.completed.length > 0 && (
        <div className="space-y-2.5">
          <p className={cn("ui-kicker text-text-muted", microLabels && "text-micro")}>
            {copy.completed} · {data.completed.length}
          </p>
          <BulletList items={data.completed} kind="completed" />
        </div>
      )}
      {data.facts.length > 0 && (
        <div className="space-y-2">
          <p className={cn("ui-kicker text-text-muted", microLabels && "text-micro")}>
            {copy.facts}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            {data.facts.map((fact) => (
              <div
                key={fact}
                className="rounded-lg border border-border-subtle bg-surface-overlay px-3 py-2 text-xs leading-relaxed text-text-tertiary"
              >
                {fact}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
