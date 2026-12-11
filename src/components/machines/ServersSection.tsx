"use client";

import { useState } from "react";
import { ExternalLink, Server } from "lucide-react";
import type { MachinesResponse } from "@/app/api/machines/route";
import { MACHINES_COPY as C } from "@/config/machines";
import { deleteJson, postJson } from "@/lib/api/fetch";
import { cn } from "@/lib/utils";

const STATE_DOT = { running: "ui-dot-positive", off: "ui-dot-neutral", busy: "ui-dot-warning" };

/**
 * "Your servers": the person's own Hetzner servers, read with a read-only key
 * they paste once (lib/machines/hetzner). Until then it explains, in three
 * steps, what that means and how — and that nobody needs it.
 */
export function ServersSection({
  servers,
  role,
  onChange,
}: {
  servers: MachinesResponse["servers"];
  role: MachinesResponse["role"];
  onChange: () => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await postJson("/api/machines/hetzner", { key });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? C.servers.errors.unreachable);
        return;
      }
      setKey("");
      setOpen(false);
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const forget = async () => {
    await deleteJson("/api/machines/hetzner");
    onChange();
  };

  return (
    <section className="ui-machine" aria-label={C.servers.title}>
      <header className="ui-machine-head">
        <Server className="h-5 w-5 shrink-0 text-text-tertiary" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h2 className="ui-machine-name">
            {C.servers.title}{" "}
            {!servers.connected && (
              <span className="ui-machine-optional">{C.servers.optional}</span>
            )}
          </h2>
          <p className="ui-machine-kind">{C.servers.why}</p>
        </div>
      </header>

      {servers.connected && servers.ok && (
        <>
          {servers.list.length === 0 ? (
            <p className="text-sm text-text-secondary">{C.servers.none}</p>
          ) : (
            <ul className="ui-machine-engines" aria-label="Servers">
              {servers.list.map((s) => (
                <li key={s.id} className="ui-machine-server">
                  <div className="min-w-0 flex-1">
                    <p className="ui-machine-engine-name">{s.name}</p>
                    <p className="text-xs text-text-tertiary">
                      {[s.place, s.size, s.price].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-text-secondary">
                      <span className={cn("ui-dot", STATE_DOT[s.state])} aria-hidden="true" />
                      {C.servers.status[s.state]}
                    </span>
                    <span className={s.usedByLoki ? "text-status-positive" : "text-text-tertiary"}>
                      {s.usedByLoki ? C.servers.connectedToLoki : C.servers.notConnected}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-text-tertiary">{C.servers.oneProject}</p>
        </>
      )}

      {servers.connected && !servers.ok && (
        <p className="text-sm text-status-warning">{servers.error}</p>
      )}

      {(!servers.connected || !servers.ok) && !open && (
        <div className="flex flex-col gap-2">
          <div>
            <button
              type="button"
              className="ui-btn-secondary min-h-11"
              onClick={() => setOpen(true)}
            >
              {C.servers.connect}
            </button>
          </div>
          {/* "You don't need one" is for someone without servers, not for
              the person who runs Loki's (G, 8 Dec 2026). */}
          {!servers.connected && role !== "operator" && (
            <p className="text-xs text-text-tertiary">{C.servers.noAccount}</p>
          )}
        </div>
      )}

      {open && (
        <div className="flex flex-col gap-3">
          <ol className="ui-machine-steps">
            {C.servers.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <a
            href={C.servers.consoleUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="ui-link-subtle inline-flex w-fit items-center gap-1 text-sm"
          >
            {C.servers.consoleLabel}
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
          <label className="flex flex-col gap-1">
            <span className="text-sm text-text-primary">{C.servers.keyLabel}</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              className="ui-input"
              value={key}
              onChange={(e) => setKey(e.target.value)}
            />
            <span className="text-xs text-text-tertiary">{C.servers.keyHint}</span>
          </label>
          {error && <p className="text-sm text-status-warning">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              onClick={connect}
              disabled={busy || key.trim().length < 20}
            >
              {busy ? C.servers.saving : C.servers.save}
            </button>
            <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {servers.connected && (
        <div>
          <button type="button" className="ui-link-subtle text-xs" onClick={forget}>
            {C.servers.forget}
          </button>
        </div>
      )}
    </section>
  );
}
