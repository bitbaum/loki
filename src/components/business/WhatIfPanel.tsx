"use client";

import { useId, useState } from "react";
import { whatIf, type Model } from "@/lib/business/model";

const chf = (n: number) => `CHF ${n.toFixed(2)}`;

/**
 * "What if this many customers were on each plan" (redesign PRD 9.2 point
 * 4). Nothing is saved and nothing is sent: the numbers typed here are a
 * question, and the answer is worked out on the page from the same model
 * the tables above show. Reusable: it knows no product.
 */
export function WhatIfPanel({ model }: { model: Model }) {
  const id = useId();
  const [customers, setCustomers] = useState<Record<string, number>>({});
  const [cash, setCash] = useState("");
  const cashChf = cash.trim() === "" || !Number.isFinite(Number(cash)) ? null : Number(cash);
  const result = whatIf(model, customers, cashChf);
  return (
    <div className="ui-fin-whatif">
      <div className="ui-fin-fields">
        {model.units.map((u) => (
          <label key={u.id} htmlFor={`${id}-${u.id}`} className="ui-fin-field">
            <span>{u.name}</span>
            <input
              id={`${id}-${u.id}`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              className="ui-input min-h-11"
              value={customers[u.id] ?? 0}
              onChange={(e) =>
                setCustomers((c) => ({
                  ...c,
                  [u.id]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                }))
              }
            />
          </label>
        ))}
        <label htmlFor={`${id}-cash`} className="ui-fin-field">
          <span>Cash in CHF (optional)</span>
          <input
            id={`${id}-cash`}
            type="number"
            inputMode="decimal"
            min={0}
            className="ui-input min-h-11"
            value={cash}
            placeholder="Not given"
            onChange={(e) => setCash(e.target.value)}
          />
        </label>
      </div>
      <dl className="ui-fin-result" aria-live="polite">
        <dt>Customers</dt>
        <dd>{result.customers}</dd>
        <dt>Revenue a month</dt>
        <dd>{chf(result.revenue)}</dd>
        <dt>Serving them costs at most</dt>
        <dd>{chf(result.costOfSales)}</dd>
        <dt>Known monthly costs</dt>
        <dd>{chf(result.burn)}</dd>
        <dt>{result.net < 0 ? "Short each month" : "Left each month"}</dt>
        <dd className={result.net < 0 ? "text-status-negative" : undefined}>
          {chf(Math.abs(result.net))}
        </dd>
        <dt>Runway</dt>
        <dd>
          {result.runwayMonths !== null
            ? `${result.runwayMonths} months`
            : cashChf === null
              ? "Not shown: no cash was given"
              : "No loss at these numbers"}
        </dd>
      </dl>
      {result.leftOut.length > 0 && (
        <p className="ui-fin-note">
          The monthly costs leave out what is not known: {result.leftOut.join(", ")}.
        </p>
      )}
    </div>
  );
}
