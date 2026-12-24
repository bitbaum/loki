"use client";

import { useState } from "react";
import Link from "next/link";
import { HandCoins } from "lucide-react";
import { Fold } from "@/components/ui/fold";
import { Section } from "@/components/ui/section-heading";
import { postJson } from "@/lib/api/fetch";
import type { MarketView } from "@/lib/compute/market-view";
import { LISTING_WHILE_CLOSED } from "@/lib/compute/marketplace-flags";
import { AskCard } from "./AskCard";
import { MyListings } from "./MyListings";
import { RulesLine } from "./market-parts";

type Props = {
  market: MarketView;
  sharingOpen: boolean;
  onChange: () => void;
};

/** Your own computers, offered to others, and who asks for them. */
export function OfferTab({ market, sharingOpen, onChange }: Props) {
  return (
    <div className="flex flex-col gap-6">
      <p className="ui-mnext">
        <HandCoins className="h-5 w-5 shrink-0" aria-hidden />
        <span>
          <strong>Let others use your computer while you do not.</strong> Free or for your price.
          You say yes to each person, and you can end it at any time.
        </span>
      </p>
      <Asked market={market} onChange={onChange} />
      <Section title="Your listings">
        <MyListings market={market} open onChange={onChange} />
      </Section>
      {sharingOpen && <InviteCard />}
      <RulesLine />
    </div>
  );
}

/** Both sides' requests while the marketplace is closed: they can still be ended. */
function Asked({ market, onChange, both }: Pick<Props, "market" | "onChange"> & { both?: true }) {
  const asks = market.asks.filter((a) => both || a.side === "owner");
  const open = asks.filter((a) => a.acts.length > 0);
  const over = asks.filter((a) => a.acts.length === 0);
  return (
    <>
      {open.length > 0 && (
        <Section title={both ? "Requests" : "People asking"}>
          <ul className="flex flex-col gap-3">
            {open.map((ask) => (
              <AskCard key={ask.id} ask={ask} onChange={onChange} />
            ))}
          </ul>
        </Section>
      )}
      {over.length > 0 && (
        <Fold title="Earlier requests" note={String(over.length)}>
          <ul className="flex flex-col gap-3">
            {over.map((ask) => (
              <AskCard key={ask.id} ask={ask} onChange={onChange} />
            ))}
          </ul>
        </Fold>
      )}
    </>
  );
}

function InviteCard() {
  return (
    <article className="ui-mrow flex flex-col gap-3 p-4">
      <p className="font-medium text-text-primary">Share a computer with someone you invite</p>
      <p className="text-sm text-text-secondary">
        You send them a link, choose how they may use it, and can end it at any time. Their work
        runs sealed off from your files and your home network.
      </p>
      <p className="text-sm text-text-tertiary">Free · no money involved</p>
      <Link href="/compute?share=1" className="ui-btn-secondary min-h-11 self-start">
        Share your computer
      </Link>
    </article>
  );
}

/** While the marketplace is closed: people you invite, Orbis, and a listing to prepare. */
export function OfferTabClosed({
  market,
  sharingOpen,
  onChange,
  drafts,
}: Props & { drafts: { id: string; machine: string; kind: string }[] }) {
  const [consent, setConsent] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const saveOrbis = async () => {
    const res = await postJson("/api/compute/offers", {
      machine: "Your machine",
      kind: "orbis",
      consent,
    });
    const body = (await res.json().catch(() => null)) as {
      message?: string;
      error?: string;
    } | null;
    setMessage(body?.message ?? body?.error ?? "Saved as a draft.");
    onChange();
  };
  return (
    <div className="flex flex-col gap-3">
      <p className="ui-mnext" role="status">
        <span>
          <strong>Offer what you do not use.</strong> People you invite first. The marketplace is
          not open yet.
        </span>
      </p>
      <Asked market={market} onChange={onChange} both />
      {sharingOpen && <InviteCard />}
      <article className="ui-mrow flex flex-col gap-3 p-4">
        <p className="font-medium text-text-primary">Share an idle machine or GPU on Orbis</p>
        <p className="text-sm text-text-secondary">
          A consenting friend’s machine can run jobs. The owner earns Cat Credits. When the owner
          needs the machine again, the job yields back at once. No payment other than credits.
        </p>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          I consent to share this machine while it is idle
        </label>
        <button
          type="button"
          className="ui-btn-secondary min-h-11 self-start"
          onClick={() => void saveOrbis()}
        >
          Save sharing
        </button>
      </article>
      <article className="ui-mrow flex flex-col gap-3 p-4">
        <p className="font-medium text-text-primary">List a server or GPU on the marketplace</p>
        <p className="text-sm text-text-secondary">{LISTING_WHILE_CLOSED}</p>
        <MyListings market={market} open={false} onChange={onChange} />
      </article>
      {drafts.length > 0 && (
        <ul className="flex flex-col gap-2">
          {drafts.map((offer) => (
            <li key={offer.id} className="text-sm text-text-secondary">
              Draft · {offer.kind === "orbis" ? "Orbis share" : "team lend"} · {offer.machine}
            </li>
          ))}
        </ul>
      )}
      {message && <p className="text-sm text-text-secondary">{message}</p>}
      <p className="text-sm text-text-tertiary">
        Nothing runs on your machine without the rules you set.
      </p>
      <Link href="/compute" className="ui-btn-ghost min-h-11 self-start">
        Back to Compute
      </Link>
    </div>
  );
}
