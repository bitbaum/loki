"use client";

import { useState } from "react";
import type { PairingAnswer } from "@/app/api/agent-tokens/pair/route";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";

const C = MACHINES_COPY.add.code;

/** The code a machine shows: type it, read which machine it is, say yes. */
export function PairByCode({ autoFocus = false }: { autoFocus?: boolean }) {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<PairingAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = async (yes: boolean) => {
    setBusy(true);
    setError(null);
    const res = await postJson("/api/agent-tokens/pair", { code, yes }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as
      (PairingAnswer & { error?: string }) | null;
    setBusy(false);
    if (res?.ok && body) return setFound(body);
    setFound(null);
    setError(body?.error ?? C.failed);
  };

  if (found?.added)
    return (
      <p className="text-sm font-medium text-status-positive" role="status">
        {C.added(found.machineName)}
      </p>
    );

  if (found)
    return (
      <div className="flex flex-col gap-3" role="group" aria-label={C.confirm(found.machineName)}>
        <p className="font-medium text-text-primary">{C.confirm(found.machineName)}</p>
        <p className="text-sm text-text-secondary">{C.warning}</p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy}
            onClick={() => void send(true)}
          >
            {busy ? C.adding : C.yes}
          </button>
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy}
            onClick={() => {
              setFound(null);
              setCode("");
            }}
          >
            {C.no}
          </button>
        </div>
      </div>
    );

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        void send(false);
      }}
    >
      <label className="flex flex-col gap-1 text-sm text-text-secondary">
        {C.label}
        <span className="flex gap-2">
          <input
            className="ui-input ui-pair-code min-h-11 min-w-0 flex-1"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="XXXX-XXXX"
            maxLength={12}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus={autoFocus}
            required
          />
          <button type="submit" className="ui-btn-secondary min-h-11 shrink-0" disabled={busy}>
            {busy ? C.looking : C.next}
          </button>
        </span>
      </label>
      {error && (
        <p className="text-sm text-status-negative" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
