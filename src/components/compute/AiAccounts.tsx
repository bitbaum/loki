import Link from "next/link";
import { missingAccounts, type AiAccount } from "@/lib/compute/ai-accounts";
import { readAiAccounts } from "@/lib/compute/read-ai-accounts";
import { OWN_MODEL_SETTINGS_PATH } from "@/lib/own-model-path";

/** Compute → AI: a person's plans, limits, credits and balances (R132). */
export async function AiAccounts({ userId }: { userId: string }) {
  const accounts = await readAiAccounts(userId).catch(() => null);
  return <AiAccountList accounts={accounts} />;
}

export function AiAccountsLoading() {
  return <p className="mb-5 text-sm text-text-secondary">Asking your AI companies…</p>;
}

export function AiAccountList({ accounts }: { accounts: AiAccount[] | null }) {
  if (!accounts)
    return (
      <p className="mb-5 text-sm text-text-secondary">
        Your plans and balances did not load. Reload the page.
      </p>
    );
  const missing = missingAccounts(accounts);
  return (
    <section className="mb-6 flex flex-col gap-3" aria-label="Your plans and balances">
      <h2 className="ui-mgroup-title">Your plans and balances</h2>
      {accounts.map((a) => (
        <article key={a.id} className="ui-card-shell p-4" data-ai-account={a.id}>
          <h3 className="font-medium">{a.label}</h3>
          <p className="mt-1">{a.plan ?? "Plan not known"}</p>
          <p className="text-sm text-text-secondary">{a.planFrom}</p>
          {a.left.length > 0 && (
            <ul className="mt-2 text-sm">
              {a.left.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          )}
          {a.credits && (
            <p className="mt-2 text-sm">
              {a.credits.line}{" "}
              <a
                className="underline underline-offset-2"
                href={a.credits.claim.url}
                target="_blank"
                rel="noreferrer"
              >
                {a.credits.claim.label}
              </a>
            </p>
          )}
          <div className={a.balanceKnown ? "mt-2 text-sm" : "mt-2 text-sm text-text-secondary"}>
            {a.balance.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
          {a.usedByLoki && <p className="mt-1 text-sm">{a.usedByLoki}</p>}
          <p className="mt-3 flex flex-wrap gap-2">
            {a.links.map((l) => (
              <a
                key={l.url + l.label}
                className="ui-btn-secondary min-h-11"
                href={l.url}
                target="_blank"
                rel="noreferrer"
              >
                {l.label}
              </a>
            ))}
          </p>
        </article>
      ))}
      <p className="text-sm text-text-secondary">
        {accounts.length === 0
          ? "None yet. "
          : missing.length > 0
            ? `Not here: ${missing.join(", ")}. `
            : ""}
        A company appears when one of its tools is signed in on a computer of yours, or when you{" "}
        <Link className="underline underline-offset-2" href={OWN_MODEL_SETTINGS_PATH}>
          give Loki a key
        </Link>
        .
      </p>
    </section>
  );
}
