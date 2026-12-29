"use client";

import { useCallback, useEffect, useState } from "react";
import type { PairingAnswer } from "@/app/api/agent-tokens/pair/route";
import { MACHINES_COPY } from "@/config/machines";
import { postJson } from "@/lib/api/fetch";
import { codeInAddress, takeCode } from "@/lib/compute/kept-code";

const C = MACHINES_COPY.add.code;

/**
 * The code a machine shows: type it, read which machine it is, say yes. A
 * machine with a screen opens this page with its code behind the "#", where no
 * server sees it; the question then stands here at once. Such an address can
 * come from anybody, so nothing is added without the yes.
 */
export function PairByCode({ autoFocus = false }: { autoFocus?: boolean }) {
  const [code, setCode] = useState("");
  const [found, setFound] = useState<PairingAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [replaceMachineId, setReplaceMachineId] = useState("");
  const [machines, setMachines] = useState<{ id: string; name: string }[]>([]);

  const send = useCallback(async (code: string, yes: boolean, replace?: string) => {
    setBusy(true);
    setError(null);
    const res = await postJson("/api/agent-tokens/pair", {
      code,
      yes,
      ...(yes && replace ? { replaceMachineId: replace } : {}),
    }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as
      (PairingAnswer & { error?: string }) | null;
    setBusy(false);
    if (res?.ok && body) {
      if (!body.added) {
        const list = await fetch("/api/machines")
          .then((r) => r.json())
          .catch(() => null);
        const cards = [list?.computer, list?.loki, ...(list?.others ?? [])].filter(
          (m: { computer?: string; name?: string } | null) => m?.computer,
        ) as { computer: string; name: string }[];
        setMachines(cards.map((m) => ({ id: m.computer, name: m.name })));
      }
      return setFound(body);
    }
    setFound(null);
    setError(body?.error ?? C.failed);
  }, []);

  useEffect(() => {
    const read = () => {
      // In the address, or kept while the person signed in.
      const given = codeInAddress(window.location.hash) ?? takeCode();
      if (!given) return;
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
      setCode(given);
      void send(given, false);
    };
    const soon = setTimeout(read, 0);
    window.addEventListener("hashchange", read);
    return () => {
      clearTimeout(soon);
      window.removeEventListener("hashchange", read);
    };
  }, [send]);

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
        <p className="text-sm text-text-secondary">{C.shows(code.toUpperCase())}</p>
        {machines.length > 0 && (
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            Replace a computer already on this account
            <select
              className="ui-input min-h-11"
              value={replaceMachineId}
              onChange={(e) => setReplaceMachineId(e.target.value)}
            >
              <option value="">Add as a new computer</option>
              {machines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy}
            onClick={() => void send(code, true, replaceMachineId)}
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
        void send(code, false);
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
