import type { Check, Model } from "@/lib/business/model";
import { breakEven, round } from "@/lib/business/model";
import { WhatIfPanel } from "./WhatIfPanel";

const STATUS_WORD = { fact: "Fact", assumption: "Assumption", unknown: "Unknown" } as const;
const chf = (n: number) => `CHF ${n.toFixed(2)}`;

/**
 * The financial model, for a product's Business area (redesign PRD 9.2 point
 * 4; items R16, R16.1): the checks that ran, what each plan costs to serve at
 * most, the cost ledger with a source and a status on every line, and a
 * what-if. Reusable: it is given a model; it knows no product.
 *
 * Every figure has its source beside it. A cost that is not known reads
 * "unknown" and is left out of the totals, and the page says so.
 */
export function FinancialModel({
  model,
  checks,
  downloads,
}: {
  model: Model;
  checks: Check[];
  /** Where the two tables can be downloaded, when they can. */
  downloads?: { ledger: string; plans: string };
}) {
  const failed = checks.filter((c) => !c.ok);
  return (
    <div className="ui-fin">
      <p className="ui-biz-source">Inputs as of {model.asOf || "a date the file does not give"}.</p>

      <div className="ui-fin-block" aria-label="Checks">
        <h3 className="ui-fin-title">Checks</h3>
        {failed.length === 0 ? (
          <p className="ui-fin-ok">
            All {checks.length} checks pass: no plan is sold at a loss, AI stays under its share of
            each price, and nothing unknown is counted as zero.
          </p>
        ) : (
          <>
            <p className="ui-fin-bad" role="alert">
              {failed.length} of {checks.length} checks fail.
            </p>
            <ul className="ui-fin-list">
              {failed.map((c) => (
                <li key={c.message}>{c.message}</li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="ui-fin-block" aria-label="Plans">
        <h3 className="ui-fin-title">What a sale costs at most</h3>
        <p className="ui-biz-source">
          Per 30 days: the payment fee, AI at its cap, and a share of the server. The last column is
          how many sales of that plan alone cover the known monthly costs.
        </p>
        <div className="ui-fin-scroll">
          <table className="ui-fin-table">
            <thead>
              <tr>
                <th scope="col">Plan</th>
                <th scope="col">Price</th>
                <th scope="col">Fee</th>
                <th scope="col">AI at cap</th>
                <th scope="col">Server</th>
                <th scope="col">All-in</th>
                <th scope="col">Left</th>
                <th scope="col">To break even</th>
              </tr>
            </thead>
            <tbody>
              {model.units.map((u) => {
                const sales = breakEven(u, model.toolsBurn);
                return (
                  <tr key={u.id}>
                    <th scope="row">
                      {u.name} <span className="ui-fin-status">{STATUS_WORD[u.status]}</span>
                    </th>
                    <td data-label="Price">{chf(u.price30d)}</td>
                    <td data-label="Fee">{chf(u.fee)}</td>
                    <td data-label="AI at cap">{chf(u.aiAtCap)}</td>
                    <td data-label="Server">{chf(u.hostingShare)}</td>
                    <td data-label="All-in">
                      <span>
                        {chf(u.allIn)} <span className="ui-fin-status">{u.allInPct}%</span>
                      </span>
                    </td>
                    <td data-label="Left">{chf(round(u.contribution))}</td>
                    <td data-label="To break even">
                      {sales === null ? "Never: a sale leaves nothing" : `${sales} sales`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="ui-fin-block" aria-label="Cost ledger">
        <h3 className="ui-fin-title">Cost ledger</h3>
        <p className="text-base text-text-primary">
          {chf(model.toolsBurn)} a month in known costs.
        </p>
        {model.unknownCosts.length > 0 && (
          <p className="ui-fin-note">
            Not in that total, because the amount is not known: {model.unknownCosts.join(", ")}.
          </p>
        )}
        <div className="ui-fin-scroll">
          <table className="ui-fin-table">
            <thead>
              <tr>
                <th scope="col">Cost</th>
                <th scope="col">A month</th>
                <th scope="col">Status</th>
                <th scope="col">Source</th>
              </tr>
            </thead>
            <tbody>
              {model.ledger.map((l) => (
                <tr key={l.id}>
                  <th scope="row">
                    {l.item} <span className="ui-fin-status">{l.vendor}</span>
                  </th>
                  <td data-label="A month">{l.chfMonth === null ? "unknown" : chf(l.chfMonth)}</td>
                  <td data-label="Status">{STATUS_WORD[l.status]}</td>
                  <td data-label="Source" className="ui-fin-source">
                    {l.source || "no source given"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {downloads && (
          <p className="flex flex-wrap gap-2">
            <a href={downloads.ledger} className="ui-btn-secondary min-h-11">
              Download the ledger (CSV)
            </a>
            <a href={downloads.plans} className="ui-btn-secondary min-h-11">
              Download the plans (CSV)
            </a>
          </p>
        )}
      </div>

      <div className="ui-fin-block" aria-label="What if">
        <h3 className="ui-fin-title">What if</h3>
        <WhatIfPanel model={model} />
      </div>
    </div>
  );
}
