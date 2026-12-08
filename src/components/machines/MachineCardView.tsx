"use client";

import { useState } from "react";
import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { MachineCard, MachineTool } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { cn } from "@/lib/utils";

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129_600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}

/** One machine Loki works on: on or not, its size, what it is working on,
 *  and the AI tools there — each one a person can switch, switchable here. */
export function MachineCardView({
  m,
  icon: Icon,
  onChange,
}: {
  m: MachineCard;
  icon: LucideIcon;
  onChange: () => void;
}) {
  return (
    <section className="ui-machine" aria-label={m.name}>
      <header className="ui-machine-head">
        <Icon className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="ui-machine-name">{m.name}</h2>
          <p className="ui-machine-kind">{m.kind}</p>
        </div>
        <span className={cn("ui-machine-state", m.online && "ui-machine-state-on")}>
          <span
            className={cn("ui-dot", m.online ? "ui-dot-positive" : "ui-dot-neutral")}
            aria-hidden="true"
          />
          {m.online ? "On" : "Off"}
        </span>
      </header>

      <dl className="ui-machine-facts">
        <dt>{C.facts.size}</dt>
        <dd>{m.size ?? C.facts.notReported}</dd>
        {m.busy && (
          <>
            <dt>{C.facts.busy}</dt>
            <dd>{m.busy}</dd>
          </>
        )}
        {/* Online is the live connection; the rest is the machine's last
            full report, every 5 minutes. "Online · seen 20 min ago" read
            as a contradiction (G, 7 Dec 2026). */}
        <dt>{m.online ? C.facts.connected : C.facts.lastSeen}</dt>
        <dd>
          {m.online ? C.facts.now : ago(m.lastSeen)}
          {m.version
            ? m.id === "cloud"
              ? ` · version ${m.version}`
              : ` · Loki Desktop ${m.version}`
            : ""}
        </dd>
        <dt>{C.facts.working}</dt>
        <dd>
          {m.sessions.length === 0
            ? C.facts.nothing
            : `${m.sessions.length} session${m.sessions.length === 1 ? "" : "s"}`}
        </dd>
      </dl>

      {m.queue && <QueueView queue={m.queue} />}

      {m.tools.length > 0 && (
        <div className="flex flex-col gap-2">
          <div>
            <h3 className="ui-machine-engines-title">{C.tools.title}</h3>
            <p className="text-xs text-text-tertiary">{C.tools.why}</p>
          </div>
          <ul className="ui-machine-engines" aria-label={C.tools.title}>
            {m.tools.map((t) => (
              <ToolRow key={t.id} t={t} onChange={onChange} />
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <Link
          href={`/terminal?source=${m.id === "cloud" ? "cloud" : "machine"}`}
          className="ui-btn-secondary min-h-11"
        >
          Open its terminal
        </Link>
      </div>
    </section>
  );
}

/** What runs on this machine now and what waits, oldest first. */
function QueueView({ queue }: { queue: NonNullable<MachineCard["queue"]> }) {
  const idle = !queue.running && queue.waiting.length === 0;
  return (
    <div className="flex flex-col gap-2">
      <div>
        <h3 className="ui-machine-engines-title">{C.queue.title}</h3>
        <p className="text-xs text-text-tertiary">{C.queue.why}</p>
      </div>
      {idle ? (
        <p className="text-sm text-text-secondary">{C.queue.idle}</p>
      ) : (
        <ol className="ui-machine-engines" aria-label={C.queue.title}>
          {queue.running && (
            <li className="ui-machine-engine">
              <span className="ui-machine-engine-name">{queue.running.what}</span>
              <span className="ui-machine-engine-status text-status-positive">
                {C.queue.running} · {ago(queue.running.since).replace(" ago", "")}
              </span>
            </li>
          )}
          {queue.waiting.map((w, i) => (
            <li key={`${w.what}-${w.since}`} className="ui-machine-engine">
              <span className="ui-machine-engine-name">{w.what}</span>
              <span className="ui-machine-engine-status">
                {C.queue.waiting} · {i + 1} in line · {ago(w.since).replace(" ago", "")}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function ToolRow({ t, onChange }: { t: MachineTool; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const flip = async () => {
    setBusy(true);
    try {
      await postJson("/api/machines/ai-tools", { tool: t.id, on: !t.on });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="ui-machine-engine">
      <span className="ui-machine-engine-name">{t.label}</span>
      <span className="flex items-center gap-3">
        <span
          className={cn(
            "ui-machine-engine-status",
            t.tone === "positive" && "text-status-positive",
            t.tone === "warning" && "text-status-warning",
          )}
        >
          {t.status}
          {t.note ? ` · ${t.note}` : ""}
        </span>
        {t.switchable && (
          <button
            type="button"
            className="ui-btn-ghost min-h-9 px-2 text-xs"
            onClick={flip}
            disabled={busy}
            aria-label={`${t.on ? C.tools.turnOff : C.tools.turnOn} ${t.label}`}
          >
            {t.on ? C.tools.turnOff : C.tools.turnOn}
          </button>
        )}
      </span>
    </li>
  );
}
