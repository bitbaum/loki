"use client";

import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Loader2 } from "lucide-react";
import { patchJson } from "@/lib/api/fetch";
import { TOAST_SHORT_MS } from "@/lib/constants/timings";
import { providerLabel } from "@/config/quota-alternatives";
import { parseProviderOrder } from "@/lib/provider-switch";
import { engineStateLine } from "@/lib/agents/engine-state-line";
import type { LaunchOptions } from "@/lib/agents/launch-options";
import { sessionEngineOrder } from "@/lib/agents/launch-registry";
import type { UserPreferencesData } from "@/db/queries/user-preferences";

/**
 * The order the fleet reaches for a new provider in when one runs out.
 *
 * This is the half of "one-tap provider switch" that makes the tap predictable.
 * Without it the chooser had to pick from a hardcoded fleet default, so the
 * button said "Try Cursor" to an operator whose Cursor subscription lapsed
 * months ago — and the only way to change it was to set a per-project agent
 * preference, project by project, after the fact.
 *
 * Deliberately a list and not a per-agent toggle: an agent the operator does
 * not want is simply ranked last, and nothing is ever hidden from the chooser.
 * A provider that is genuinely unusable is already excluded by evidence (not
 * installed, or observed out of quota) — hiding it here as well would give two
 * different mechanisms the same job and no way to tell which one applied.
 */
export function ProviderOrderSettings({ initialPrefs }: { initialPrefs: UserPreferencesData }) {
  const [order, setOrder] = useState(() =>
    sessionEngineOrder(parseProviderOrder(initialPrefs.agentOrder)),
  );
  const [savedOrder, setSavedOrder] = useState(order);
  const [chosen, setChosen] = useState(() => parseProviderOrder(initialPrefs.agentOrder) !== null);
  /** Each tool's state now, and when a used-up one is back. */
  const [machines, setMachines] = useState<LaunchOptions["machines"]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/terminal/launch-options", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<LaunchOptions>) : null))
      .then((body) => setMachines(body?.machines ?? []))
      // The order can be set without it; only the states are missing.
      .catch(() => undefined);
  }, []);

  const dirty = order.join(",") !== savedOrder.join(",");

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item!);
    setOrder(next);
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    setError("");
    setSaved(false);
    try {
      const res = await patchJson("/api/me/preferences", { agentOrder: order });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setError(body.error ?? "Failed to save");
        return;
      }
      setSavedOrder(order);
      setChosen(true);
      setSaved(true);
      setTimeout(() => setSaved(false), TOAST_SHORT_MS);
    } catch {
      setError("No connection. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="ui-settings-section">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-text-primary">Which agent goes next</h2>
        <p className="text-sm text-text-secondary">
          When an AI tool runs out, the next one on this list that is ready goes on.
        </p>
        <p className="text-sm text-text-tertiary">
          {chosen ? "Your saved order." : "Loki's default order. You have not changed it."}
        </p>
      </div>

      <ol className="space-y-2">
        {order.map((id, i) => (
          <li key={id} className="ui-list-item">
            <span className="flex min-w-0 items-baseline gap-2">
              <span className="text-sm text-text-tertiary">{i + 1}</span>
              <span className="min-w-0">
                <span className="block truncate text-base text-text-primary">
                  {providerLabel(id)}
                </span>
                <span className="block text-xs text-text-secondary">
                  {engineStateLine(machines, id)?.line}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={() => move(i, -1)}
                disabled={i === 0}
                className="ui-btn-icon"
                title={`Move ${providerLabel(id)} up`}
                aria-label={`Move ${providerLabel(id)} up`}
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => move(i, 1)}
                disabled={i === order.length - 1}
                className="ui-btn-icon"
                title={`Move ${providerLabel(id)} down`}
                aria-label={`Move ${providerLabel(id)} down`}
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </span>
          </li>
        ))}
      </ol>

      {error && <p className="ui-error">{error}</p>}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="ui-btn-secondary"
        >
          {saving ? <Loader2 className="ui-spinner-xs" /> : null}
          Save order
        </button>
        {saved && (
          <span className="flex items-center gap-1 text-xs text-status-positive">
            <Check className="h-3 w-3" /> Saved
          </span>
        )}
      </div>
    </section>
  );
}
