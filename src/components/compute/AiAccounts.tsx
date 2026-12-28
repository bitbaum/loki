import { alternatives } from "@bitbaum/ai-kit/market";
import { readAiAccounts } from "@/lib/compute/read-ai-accounts";
import { AiMarketPanel } from "./AiMarketPanel";

/** Compute → AI: what a person has, what it costs, and what else there is (R132). */
export async function AiAccounts({ userId }: { userId: string }) {
  const accounts = await readAiAccounts(userId).catch(() => null);
  if (!accounts)
    return (
      <p className="mb-5 text-sm text-text-secondary">
        Your plans and balances did not load. Reload the page.
      </p>
    );
  // "computer": Loki's builders run the companies' own tools on the person's machines.
  return <AiMarketPanel accounts={accounts} offers={alternatives(accounts, "computer")} />;
}

export function AiAccountsLoading() {
  return <p className="mb-5 text-sm text-text-secondary">Asking your AI companies…</p>;
}
