"use client";

import { useEffect, useState } from "react";
import { getJson, postJson } from "@/lib/api/fetch";
import type { RunnerLimits } from "@/lib/machine-info";
import { LIMIT_FIELDS, type LimitId, type MachineLimits } from "@/lib/machines/limits";

/** What the machine uses now, in the units of the fields. */
function usedNow(now: RunnerLimits): Record<LimitId, number> {
  const gb = (mb: number) => Math.round((mb / 1024) * 10) / 10;
  return {
    sessionMemoryGb: gb(now.boxMemoryMb),
    minFreeGb: gb(now.minAvailableMb),
    swapPercent: Math.round(now.maxSwapPercent),
    workingMax: now.workingMax,
    liveMax: now.liveMax,
  };
}

/**
 * When a session waits, and when one is stopped for memory: read from the
 * machine, changed here, used at its next check (R76, R137).
 */
export function LimitsPanel({
  machineId,
  now,
}: {
  machineId: "cloud" | "local";
  now: RunnerLimits;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Partial<Record<LimitId, string>> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const used = usedNow(now);

  useEffect(() => {
    if (!open || draft) return;
    getJson<{ limits: MachineLimits }>(`/api/machines/limits?machine=${machineId}`)
      .then(({ limits }) =>
        setDraft(Object.fromEntries(Object.entries(limits).map(([k, v]) => [k, String(v)]))),
      )
      .catch(() => setNote("Your limits could not be read."));
  }, [open, draft, machineId]);

  async function save() {
    const limits: MachineLimits = {};
    for (const f of LIMIT_FIELDS) {
      const text = draft?.[f.id]?.trim();
      if (!text) continue;
      const n = Number(text);
      if (!(n >= f.min && n <= f.max)) {
        setNote(`${f.label}: a number from ${f.min} to ${f.max}.`);
        return;
      }
      limits[f.id] = n;
    }
    const res = await postJson("/api/machines/limits", { machine: machineId, limits }).catch(
      () => null,
    );
    setNote(
      res?.ok
        ? "Saved. The machine uses it from its next check, within a minute."
        : "Not saved. Try again.",
    );
  }

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="ui-tap text-sm text-text-secondary">Change these limits</summary>
      {draft && (
        <form
          className="flex flex-col gap-3 pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          {LIMIT_FIELDS.map((f) => (
            <label key={f.id} className="flex flex-col gap-1 text-sm">
              <span>
                {f.label}
                {f.unit ? ` (${f.unit})` : ""}
              </span>
              <input
                className="ui-input min-h-11"
                type="number"
                inputMode="decimal"
                min={f.min}
                max={f.max}
                step={f.step}
                placeholder={`${used[f.id]} now`}
                value={draft[f.id] ?? ""}
                onChange={(e) => setDraft({ ...draft, [f.id]: e.target.value })}
              />
            </label>
          ))}
          <p className="text-xs text-text-tertiary">
            Leave a field empty to let the machine decide. A session near its limit is warned at
            80%. When the machine has memory to spare, a session may hold up to half of what is
            free.
          </p>
          <button type="submit" className="ui-btn-primary min-h-11 self-start">
            Save limits
          </button>
        </form>
      )}
      {note && (
        <p role="status" className="pt-2 text-sm">
          {note}
        </p>
      )}
    </details>
  );
}
