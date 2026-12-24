"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { List, ListRow } from "@/components/ui/list-row";
import { Modal } from "@/components/ui/modal";
import type { PlanPreview } from "@/lib/admin/plan-change";

type EditablePlan = {
  key: "personal" | "pro" | "team";
  name: string;
  priceMonthly: number;
  engineUsd: number;
  /** The owner changed it before, so it can be put back. */
  changed: boolean;
};
type Answer = {
  preview?: PlanPreview;
  to?: { priceMonthly: number; engineUsd: number };
  saved?: boolean;
  error?: string;
};

/**
 * Change a plan's price or AI time (R16.2): what a sale would cost and leave
 * is shown first, and saving changes Pricing, Settings and this page together.
 */
export function PlanEditor({ plans, currency }: { plans: EditablePlan[]; currency: string }) {
  const [editing, setEditing] = useState<EditablePlan | null>(null);
  return (
    <>
      <List aria-label="Prices and AI time">
        {plans.map((p) => (
          <ListRow
            key={p.key}
            title={p.name}
            secondary={`$${p.engineUsd} of AI time a month`}
            trailing={`${currency} ${p.priceMonthly}`}
            onClick={() => setEditing(p)}
          />
        ))}
      </List>
      {editing && (
        <EditSheet
          key={editing.key}
          plan={editing}
          currency={currency}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function EditSheet({
  plan,
  currency,
  onClose,
}: {
  plan: EditablePlan;
  currency: string;
  onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [price, setPrice] = useState(String(plan.priceMonthly));
  const [usd, setUsd] = useState(String(plan.engineUsd));
  const [seen, setSeen] = useState<{ undo: boolean; preview: PlanPreview; to: string } | null>(
    null,
  );
  const [yesLoss, setYesLoss] = useState(false);
  const [yesOrangeCat, setYesOrangeCat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const whole = (v: string) => /^\d+$/.test(v.trim());
  const valid = whole(price) && Number(price) > 0 && whole(usd);
  const terms = (t: { priceMonthly: number; engineUsd: number }) =>
    `${currency} ${t.priceMonthly} a month, with $${t.engineUsd} of AI time`;

  async function send(what: "preview" | "save" | "undo") {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          do: what,
          plan: plan.key,
          ...(what === "undo" ? {} : { priceMonthly: Number(price), engineUsd: Number(usd) }),
          yesLoss,
          yesOrangeCat,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as Answer;
      if (data.saved) {
        router.refresh();
        onClose();
        return;
      }
      if (data.preview && data.to)
        setSeen({ undo: what === "undo", preview: data.preview, to: terms(data.to) });
      if (!res.ok) setError(data.error ?? "Nothing was changed. Try again.");
    } catch {
      setError("Nothing was changed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  function edit(set: (v: string) => void, value: string) {
    set(value);
    setSeen(null);
    setYesLoss(false);
    setYesOrangeCat(false);
    setError(null);
  }

  const p = seen?.preview;
  const ready =
    p !== undefined && (!p.needsLossYes || yesLoss) && (!p.needsOrangeCatYes || yesOrangeCat);

  return (
    <Modal
      onClose={onClose}
      size="sm"
      position="bottom-mobile"
      disableClose={busy}
      labelledBy={`${id}-title`}
    >
      <h2 id={`${id}-title`} className="text-base font-semibold text-text-primary">
        {plan.name}
      </h2>
      <div className="ui-fin-fields">
        <label htmlFor={`${id}-price`} className="ui-fin-field">
          <span>Price a month, in {currency}</span>
          <input
            id={`${id}-price`}
            inputMode="numeric"
            className="ui-input min-h-11"
            value={price}
            onChange={(e) => edit(setPrice, e.target.value)}
          />
        </label>
        <label htmlFor={`${id}-usd`} className="ui-fin-field">
          <span>AI time a month, in dollars</span>
          <input
            id={`${id}-usd`}
            inputMode="numeric"
            className="ui-input min-h-11"
            value={usd}
            onChange={(e) => edit(setUsd, e.target.value)}
          />
        </label>
      </div>
      {!valid && <p className="text-sm text-text-secondary">Whole numbers only.</p>}

      {seen && p && (
        <div className="flex flex-col gap-2" role="status">
          <p className="text-sm text-text-primary">
            {seen.undo ? "Back to " : "Then: "}
            {seen.to}.
          </p>
          {p.figures ? (
            <p className="text-sm text-text-secondary">
              A sale costs at most CHF {p.figures.cost.toFixed(2)} and leaves CHF{" "}
              {p.figures.left.toFixed(2)}.{" "}
              {p.figures.breakEven === null
                ? "No number of sales would cover the monthly costs."
                : `${p.figures.breakEven} sales a month cover the known costs.`}
            </p>
          ) : (
            <p className="text-sm text-text-secondary">
              What a sale costs cannot be worked out here: the financial model has no inputs on this
              server.
            </p>
          )}
          {p.failing.map((line) => (
            <p key={line} className="text-sm text-status-warning">
              {line}
            </p>
          ))}
          <p className="text-sm text-text-secondary">
            Passes already paid keep the AI time they came with.
          </p>
          {p.needsLossYes && (
            <Yes checked={yesLoss} onChange={setYesLoss}>
              {p.figures
                ? "I want this although a sale loses money"
                : "I checked what a sale costs"}
            </Yes>
          )}
          {p.needsOrangeCatYes && (
            <Yes checked={yesOrangeCat} onChange={setYesOrangeCat}>
              OrangeCat, which takes the payment, already charges this price
            </Yes>
          )}
        </div>
      )}
      {error && (
        <p className="ui-error text-sm" role="alert">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {seen ? (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy || !ready}
            onClick={() => void send(seen.undo ? "undo" : "save")}
          >
            {busy ? "Saving…" : "Save"}
          </button>
        ) : (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy || !valid}
            onClick={() => void send("preview")}
          >
            {busy ? "Working it out…" : "See what it changes"}
          </button>
        )}
        {plan.changed && !seen && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void send("undo")}
          >
            Undo the last change
          </button>
        )}
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
      </div>
    </Modal>
  );
}

function Yes({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm text-text-primary">
      <input
        type="checkbox"
        className="h-5 w-5 shrink-0"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{children}</span>
    </label>
  );
}
