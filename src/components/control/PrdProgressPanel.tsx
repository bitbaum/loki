"use client";

import { useState } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronUp, Circle, Cloud, Laptop } from "lucide-react";
import { agentLabel } from "@/lib/agent-resolution";
import { summarizePrdChecklist, type PrdChecklistItem } from "@/lib/prd-checklist";
import { cn } from "@/lib/utils";

/**
 * Compact PRD progress & attribution view (CT01, CT02, CT06).
 * Shows the active item, overall progress bar, and which runner + machine
 * completed or owns each item. Completed history stays collapsed by default
 * so mobile (390px) stays scannable.
 */
export function PrdProgressPanel({
  title = "PRD progress",
  sourceUrl,
  items,
  surface = "panel",
}: {
  title?: string;
  sourceUrl?: string | null;
  items: readonly PrdChecklistItem[];
  surface?: "panel" | "section" | "plain";
}) {
  const [showCompleted, setShowCompleted] = useState(false);
  if (items.length === 0) return null;

  const summary = summarizePrdChecklist(items);
  const activeOrRemaining = items.filter((item) => item.status !== "done");
  const completed = items.filter((item) => item.status === "done");

  const shellClass =
    surface === "panel"
      ? "ui-panel rounded-2xl p-4 sm:p-5 space-y-4"
      : surface === "plain"
        ? "space-y-4"
        : "ui-card-section space-y-4";

  return (
    <section className={shellClass} aria-label={title}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <p className="ui-kicker text-accent-text">{title}</p>
          <span className="ui-badge tabular-nums">
            {summary.done}/{summary.total} · {summary.percent}%
          </span>
        </div>
        {sourceUrl && (
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-text-muted underline underline-offset-4 hover:text-text-secondary"
          >
            Canonical PRD
          </a>
        )}
      </div>

      <div
        className="h-1.5 w-full overflow-hidden rounded-full bg-surface-overlay"
        role="progressbar"
        aria-valuenow={summary.percent}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full bg-status-positive transition-all"
          style={{ width: `${summary.percent}%` }}
        />
      </div>

      {activeOrRemaining.length > 0 && (
        <ul className="space-y-2">
          {activeOrRemaining.slice(0, 5).map((item) => (
            <PrdRow key={item.id} item={item} />
          ))}
          {activeOrRemaining.length > 5 && (
            <li className="text-xs text-text-muted">
              +{activeOrRemaining.length - 5} more remaining
            </li>
          )}
        </ul>
      )}

      {completed.length > 0 && (
        <div className="space-y-2 border-t border-border-subtle pt-3">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="flex min-h-9 w-full items-center justify-between text-xs text-text-muted hover:text-text-secondary"
          >
            <span>Completed history ({completed.length})</span>
            {showCompleted ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
          {showCompleted && (
            <ul className="space-y-2">
              {completed.map((item) => (
                <PrdRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function PrdRow({ item }: { item: PrdChecklistItem }) {
  return (
    <li className="flex items-start gap-2.5 rounded-lg border border-border-subtle bg-surface-overlay/60 px-3 py-2">
      <StatusIcon status={item.status} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="font-mono text-micro text-text-muted">{item.id}</span>
          <span
            className={cn(
              "text-sm leading-snug",
              item.status === "done" ? "text-text-secondary" : "text-text-primary",
            )}
          >
            {item.title}
          </span>
        </div>
        {(item.ownerAgent || item.machine || item.evidence) && (
          <div className="flex flex-wrap items-center gap-1.5 text-micro text-text-muted">
            {item.ownerAgent && (
              <span className="rounded bg-surface-raised px-1.5 py-0.5 text-text-secondary">
                {agentLabel(item.ownerAgent)}
              </span>
            )}
            {item.machine && (
              <span className="inline-flex items-center gap-1 rounded bg-surface-raised px-1.5 py-0.5">
                {item.machine === "cloud" ? (
                  <Cloud className="h-3 w-3" />
                ) : (
                  <Laptop className="h-3 w-3" />
                )}
                {item.machine === "cloud" ? "Cloud" : "Local"}
              </span>
            )}
            {item.evidence && (
              <span className="font-mono text-text-tertiary">{item.evidence}</span>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function StatusIcon({ status }: { status: PrdChecklistItem["status"] }) {
  if (status === "done") {
    return <Check className="mt-0.5 h-4 w-4 shrink-0 text-status-positive" />;
  }
  if (status === "in_progress") {
    return (
      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-status-warning" aria-hidden />
    );
  }
  if (status === "blocked") {
    return <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-status-negative" />;
  }
  return <Circle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-text-muted" />;
}
