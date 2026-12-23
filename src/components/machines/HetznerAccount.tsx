"use client";

import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { MACHINES_COPY as C } from "@/config/machines";
import { deleteJson, postJson } from "@/lib/api/fetch";

/** Connect the servers a person rents, with a read-only key they paste once. */
export function ConnectHetzner({
  startOpen,
  onConnected,
}: {
  startOpen: boolean;
  onConnected: () => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await postJson("/api/machines/hetzner", { key: key.trim() });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? C.servers.errors.unreachable);
        return;
      }
      onConnected();
    } catch {
      setError(C.servers.errors.unreachable);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className="ui-btn-secondary min-h-11" onClick={() => setOpen(true)}>
          {C.servers.connect}
        </button>
        <span className="text-sm text-text-tertiary">{C.add.server.readOnly}</span>
      </div>
    );
  }
  return (
    <form
      className="mt-3 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void connect();
      }}
    >
      <ol className="ui-install-steps">
        {C.servers.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      <a
        href={C.servers.consoleUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="ui-btn-secondary min-h-11 self-start"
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
      <p className="text-xs text-text-tertiary">{C.servers.oneProject}</p>
      {error && (
        <p className="text-sm text-status-warning" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="ui-btn-primary min-h-11"
          disabled={busy || key.trim().length < 20}
        >
          {busy ? C.servers.saving : C.servers.save}
        </button>
        <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Forget the key: the servers leave the list, and nothing happens to them. */
export function DisconnectHetzner({ onChange }: { onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const forget = async () => {
    setBusy(true);
    setFailed(false);
    try {
      const res = await deleteJson("/api/machines/hetzner");
      if (res.ok) onChange();
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="ui-btn-ghost min-h-11 px-2 text-sm"
        onClick={forget}
        disabled={busy}
      >
        {busy ? C.servers.forgetting : C.servers.forget}
      </button>
      {failed && (
        <p className="text-sm text-status-warning" role="alert">
          {C.servers.forgetFailed}
        </p>
      )}
    </>
  );
}
