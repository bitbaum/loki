"use client";

import type { MachineCard } from "@/app/api/machines/route";
import { Section } from "@/components/ui/section-heading";
import { cn } from "@/lib/utils";

/**
 * Truthful security posture for a machine: only shows concrete checks measured
 * by Loki Desktop or the machine's Loki agent, with plain-English fixes when
 * something needs attention.
 */
export function MachineSecurity({ machine }: { machine: MachineCard }) {
  const security = machine.about.security;
  if (!security || security.checks.length === 0) return null;

  return (
    <Section title="Security" className="flex flex-col gap-3">
      <div className="ui-mrow divide-y divide-border-subtle">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
          <span
            className={cn(
              "font-medium",
              security.warnCount > 0 ? "text-status-warning" : "text-text-primary",
            )}
          >
            {security.summary}
          </span>
        </div>
        {security.checks.map((check) => (
          <div key={check.id} className="flex flex-col gap-1 px-4 py-2.5 text-sm">
            <div className="flex items-center gap-2">
              <span
                className={cn(
                  "ui-dot shrink-0",
                  check.status === "good"
                    ? "ui-dot-positive"
                    : check.status === "warn"
                      ? "ui-dot-warning"
                      : "ui-dot-neutral",
                )}
                aria-hidden="true"
              />
              <span className="font-medium text-text-primary">{check.label}</span>
              <span className="min-w-0 flex-1 text-right text-xs text-text-secondary">
                {check.detail}
              </span>
            </div>
            {check.fix && <p className="pl-4 text-xs text-text-tertiary">{check.fix}</p>}
          </div>
        ))}
      </div>
    </Section>
  );
}
