"use client";

import { useState } from "react";
import { Cpu, HandHelping } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Fold } from "@/components/ui/fold";
import { List, ListRow, ListSearch } from "@/components/ui/list-row";
import { Section } from "@/components/ui/section-heading";
import type { MarketView } from "@/lib/compute/market-view";
import { AskCard } from "./AskCard";
import { RulesLine } from "./market-parts";

/** A search box earns its place once the list no longer fits a phone. */
const SEARCH_FROM = 9;

/** Other people's computers, and what this person asked for. */
export function BrowseTab({
  market,
  onOffer,
  onChange,
}: {
  market: MarketView;
  onOffer: () => void;
  onChange: () => void;
}) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const shown = market.listings.filter((l) =>
    `${l.title} ${l.goodFor} ${l.line} ${l.owner} ${l.priceWords}`.toLowerCase().includes(words),
  );
  const asks = market.asks.filter((a) => a.side === "guest");
  const open = asks.filter((a) => a.acts.length > 0);
  const over = asks.filter((a) => a.acts.length === 0);
  return (
    <div className="flex flex-col gap-6">
      <p className="ui-mnext">
        <Cpu className="h-5 w-5 shrink-0" aria-hidden />
        <span>
          <strong>Need a stronger computer? Use someone else’s.</strong> Pick one and ask. When its
          owner says yes, your work can run there while they are not using it.
        </span>
      </p>

      {open.length > 0 && (
        <Section title="Your requests">
          <ul className="flex flex-col gap-3">
            {open.map((ask) => (
              <AskCard key={ask.id} ask={ask} onChange={onChange} />
            ))}
          </ul>
        </Section>
      )}

      {market.listings.length === 0 ? (
        <EmptyState
          icon={HandHelping}
          title="Nobody offers a computer yet. Be the first"
          action={
            <button type="button" className="ui-btn-primary min-h-11" onClick={onOffer}>
              Offer yours
            </button>
          }
        />
      ) : (
        <Section title="Computers you can ask for">
          {market.listings.length >= SEARCH_FROM && (
            <ListSearch value={query} onChange={setQuery} placeholder="Search, for example 64 GB" />
          )}
          <List aria-label="Computers you can ask for">
            {shown.map((l) => (
              <ListRow
                key={l.id}
                href={`/compute/more/${l.id}`}
                icon={Cpu}
                title={l.title}
                status={l.online ? "positive" : "neutral"}
                secondary={[l.online ? "On now" : "Off now", l.line, l.owner]
                  .filter(Boolean)
                  .join(" · ")}
                trailing={l.priceWords}
                chevron
              />
            ))}
          </List>
          {shown.length === 0 && <EmptyState>No computer matches that.</EmptyState>}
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
      <RulesLine />
    </div>
  );
}
