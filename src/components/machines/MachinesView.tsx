"use client";

import { useState } from "react";
import Link from "next/link";
import { Cloud, Laptop, Plus, Server } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { usePoll } from "@/hooks/use-poll";
import type { MachineCard } from "@/app/api/machines/route";
import { cn } from "@/lib/utils";

/** A server is added with Loki in the chat until a one-line installer for the
 *  headless runner exists (packages/agent still installs the old daemon). */
const ASK_SERVER_HREF = `/loki?q=${encodeURIComponent(
  "I'd like to add a server as one of my machines, so sessions can run on it.",
)}`;

function ago(iso: string | null): string {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129_600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} days ago`;
}

/**
 * Every machine this account can run sessions on — Loki Cloud and the
 * person's own computers — with what each can do right now: online or not,
 * its capacity, the engines signed in there, and what is running on it
 * (docs/architecture/machines-and-engines.md). A sign-in that needs
 * attention is said here, on its machine, once.
 */
export function MachinesView() {
  const { data, loading } = usePoll<{ machines?: MachineCard[] }>("/api/machines", 15_000);
  const machines = data?.machines ?? [];
  const [adding, setAdding] = useState(false);

  return (
    <PageLayout
      title="Machines"
      subtitle="Where your sessions run, and what each machine can do right now."
      maxWidth="max-w-3xl"
    >
      <div className="flex flex-col gap-3">
        {loading && machines.length === 0 ? (
          <p className="text-sm text-text-secondary">Looking at your machines…</p>
        ) : (
          machines.map((m) => <MachineCardView key={m.id} m={m} />)
        )}
        {adding ? (
          <AddMachine onClose={() => setAdding(false)} />
        ) : (
          <button type="button" className="ui-machine-add" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Add a machine
          </button>
        )}
      </div>
    </PageLayout>
  );
}

function MachineCardView({ m }: { m: MachineCard }) {
  const Icon = m.id === "cloud" ? Cloud : Laptop;
  const state = m.closed ? "Invite only" : m.online ? "Online" : "Offline";
  return (
    <section className="ui-machine" aria-label={m.name}>
      <header className="ui-machine-head">
        <Icon className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="ui-machine-name">{m.name}</h2>
          <p className="ui-machine-kind">{m.kind}</p>
        </div>
        <span className={cn("ui-machine-state", m.online && !m.closed && "ui-machine-state-on")}>
          <span
            className={cn("ui-dot", m.online && !m.closed ? "ui-dot-positive" : "ui-dot-neutral")}
            aria-hidden="true"
          />
          {state}
        </span>
      </header>

      {m.closed ? (
        <p className="text-sm text-text-secondary">{m.closed}</p>
      ) : (
        <>
          <dl className="ui-machine-facts">
            <dt>Capacity</dt>
            <dd>{m.capacity ?? "Not reported yet: update Loki Desktop to see it"}</dd>
            {/* Online is the live connection; the rest is the machine's last
                full report, every 5 minutes. "Online · seen 20 min ago" read
                as a contradiction (G, 7 Dec 2026). */}
            <dt>{m.online ? "Connected" : "Last seen"}</dt>
            <dd>
              {m.online ? "now" : ago(m.lastSeen)}
              {m.version ? ` · Loki Desktop ${m.version}` : ""}
            </dd>
            <dt>Running</dt>
            <dd>
              {m.sessions.length === 0
                ? "Nothing"
                : `${m.sessions.length} session${m.sessions.length === 1 ? "" : "s"}`}
            </dd>
          </dl>
          {m.engines.length > 0 && (
            <h3 className="ui-machine-engines-title">AI tools signed in here</h3>
          )}
          {m.engines.length > 0 && (
            <ul className="ui-machine-engines" aria-label="AI tools signed in here">
              {m.engines.map((e) => (
                <li key={e.id} className="ui-machine-engine">
                  <span className="ui-machine-engine-name">{e.label}</span>
                  <span
                    className={cn(
                      "ui-machine-engine-status",
                      e.tone === "positive" && "text-status-positive",
                      e.tone === "warning" && "text-status-warning",
                    )}
                  >
                    {e.status}
                    {e.note ? ` · ${e.note}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/terminal?source=${m.id === "cloud" ? "cloud" : "machine"}`}
              className="ui-btn-secondary min-h-11"
            >
              Open its terminal
            </Link>
          </div>
        </>
      )}
    </section>
  );
}

function AddMachine({ onClose }: { onClose: () => void }) {
  return (
    <section className="ui-machine" aria-label="Add a machine">
      <header className="ui-machine-head">
        <Plus className="h-5 w-5 text-text-tertiary" aria-hidden="true" />
        <h2 className="ui-machine-name flex-1">Add a machine</h2>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={onClose}>
          Done
        </button>
      </header>
      <div className="ui-machine-add-way">
        <Laptop className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-text-primary">A computer</p>
          <p className="text-xs text-text-tertiary">
            Install Loki Desktop and sign in. It appears here by itself.
          </p>
        </div>
        <Link href="/download" className="ui-btn-primary min-h-11">
          Get Loki Desktop
        </Link>
      </div>
      <div className="ui-machine-add-way">
        <Server className="h-4 w-4 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-sm text-text-primary">A server</p>
          <p className="text-xs text-text-tertiary">
            A server of your own, or rented GPUs. Loki sets it up with you in the chat.
          </p>
        </div>
        <Link href={ASK_SERVER_HREF} className="ui-btn-secondary min-h-11">
          Ask Loki
        </Link>
      </div>
    </section>
  );
}
