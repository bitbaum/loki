"use client";

import { AiMarket } from "@bitbaum/chatkit/react";
import type { RankedOffer } from "@bitbaum/ai-kit/market";
import { useRouter } from "next/navigation";
import type { LokiAccount } from "@/lib/compute/ai-accounts";
import { OWN_MODEL_SETTINGS_PATH } from "@/lib/own-model-path";

/** The shared AI market, with Loki's own lines and Loki's key form. */
export function AiMarketPanel({
  accounts,
  offers,
}: {
  accounts: LokiAccount[];
  offers: RankedOffer[];
}) {
  const router = useRouter();
  return (
    <div className="mb-6">
      <AiMarket
        accounts={accounts}
        offers={offers}
        onAddKey={() => router.push(OWN_MODEL_SETTINGS_PATH)}
        more={(account) =>
          accounts
            .find((a) => a.company.id === account.company.id)
            ?.more.map((line) => <p key={line}>{line}</p>)
        }
      />
    </div>
  );
}
