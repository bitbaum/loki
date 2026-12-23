"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { EmptyState } from "@/components/ui/empty-state";
import { WhereFrom } from "@/components/ui/where-from";
import { postJson, patchJson } from "@/lib/api/fetch";
import { formatPerkExpiry, type Perk } from "@/lib/compute/perks";

export function PerksSection({
  perks,
  emailOptIn,
  advice,
  onChange,
}: {
  perks: Perk[];
  emailOptIn: boolean;
  advice: string | null;
  onChange: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState("");
  const [gives, setGives] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [cost, setCost] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await postJson("/api/compute/perks", { provider, gives, expiresAt, cost });
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(body?.error ?? "The perk could not be saved.");
        return;
      }
      setProvider("");
      setGives("");
      setExpiresAt("");
      setCost("");
      setOpen(false);
      onChange();
    } finally {
      setSaving(false);
    }
  };

  const toggleOptIn = async () => {
    await patchJson("/api/compute/perks", { emailOptIn: !emailOptIn });
    onChange();
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby="compute-perks">
      <h2 id="compute-perks" className="ui-mgroup-title">
        Perks and offers <WhereFrom of="compute-perks" />
      </h2>
      {advice && <p className="text-sm text-text-secondary">{advice}</p>}
      {perks.length === 0 ? (
        <EmptyState title="No perks added yet">
          Add a limit reset, an offer or promo credits, with the date it expires.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-2">
          {perks.map((perk) => (
            <li key={perk.id} className="ui-mrow p-4">
              <p className="font-medium text-text-primary">{perk.gives}</p>
              <p className="text-sm text-text-secondary">
                {perk.provider} · expires {formatPerkExpiry(perk.expiresAt)} · {perk.cost}
                {perk.state === "expired" ? " · Expired" : ""}
              </p>
              <p className="text-sm text-text-tertiary">
                {perk.source === "email"
                  ? `From mail${perk.sourceDetail ? ` · ${perk.sourceDetail}` : ""}`
                  : "Added by hand"}
                {perk.state === "expired" ? " · not counted as capacity" : ""}
              </p>
            </li>
          ))}
        </ul>
      )}
      {open ? (
        <form
          className="ui-card-shell flex flex-col gap-3 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            Provider
            <input
              className="ui-input min-h-11"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              maxLength={80}
              required
            />
          </label>
          <DictationField
            name="gives"
            value={gives}
            onValueChange={setGives}
            label="What it gives"
            className="text-sm text-text-secondary"
            required
            maxLength={240}
            rows={2}
            voice={LOKI_VOICE}
          />
          <label className="flex flex-col gap-1 text-sm">
            Expires
            <input
              className="ui-input min-h-11"
              type="date"
              value={expiresAt}
              onChange={(e) => setExpiresAt(e.target.value)}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            What it costs
            <input
              className="ui-input min-h-11"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
              maxLength={80}
              placeholder="Free, or the price you would pay"
              required
            />
          </label>
          {error && <p className="ui-error">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="ui-btn-primary min-h-11" disabled={saving}>
              {saving ? "Saving…" : "Save perk"}
            </button>
            <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="ui-btn-secondary min-h-11 self-start"
          onClick={() => setOpen(true)}
        >
          Add a perk
        </button>
      )}
      <label className="flex min-h-11 items-center gap-2 text-sm text-text-secondary">
        <input type="checkbox" checked={emailOptIn} onChange={() => void toggleOptIn()} />
        Look in mail from Anthropic, OpenAI and the others for perks. Off until you turn it on. Loki
        never redeems a perk without your yes.
      </label>
    </section>
  );
}
