"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { PageLayout } from "@/components/ui/page-layout";
import { EmptyState } from "@/components/ui/empty-state";
import { Segmented } from "@/components/ui/segmented";
import { WhereFrom } from "@/components/ui/where-from";
import { useFetch } from "@/hooks/use-fetch";
import {
  formatEur,
  formatUsd,
  sourceLine,
  type HetznerCloudPrice,
  type HetznerGexPrice,
  type LambdaPrice,
  type LoadedPrices,
  type PriceSource,
} from "@/lib/compute/price-list";
import type { MarketView } from "@/lib/compute/market-view";
import { BrowseTab } from "./BrowseTab";
import { CloudTab, type CloudOffer } from "./CloudTab";
import { OfferTab, OfferTabClosed } from "./OfferTab";
import { PerksSection } from "./PerksSection";
import type { Perk } from "@/lib/compute/perks";

type Tab = "browse" | "rent" | "cloud" | "offer";

type MoreResponse = {
  ok: true;
  prices: {
    readAt: string;
    stale: boolean;
    staleLabel: string | null;
    sources: PriceSource[];
    servers: HetznerCloudPrice[];
    gpuServers: HetznerGexPrice[];
    gpusByHour: LambdaPrice[];
  };
  salesOpen: boolean;
  marketplaceOpen: boolean;
  /** Others can be invited to a computer of one's own. */
  sharingOpen?: boolean;
  market: MarketView;
  lokiCloud: CloudOffer[];
  offers: Array<{ id: string; machine: string; kind: string }>;
  perks: Perk[];
  emailOptIn: boolean;
  perkAdvice: string | null;
};

/** Browsing comes first once there is something to browse. */
function tabOf(value: string | null, open: boolean): Tab {
  if (value === "cloud" || value === "offer" || value === "rent") return value;
  return open ? "browse" : "rent";
}

const TABS_OPEN = [
  { id: "browse", label: "Use one" },
  { id: "offer", label: "Offer yours" },
  { id: "cloud", label: "Loki Cloud" },
  { id: "rent", label: "Rent elsewhere" },
];
const TABS_CLOSED = [
  { id: "rent", label: "Rent elsewhere", means: "You rent it yourself. Loki never pays." },
  {
    id: "cloud",
    label: "From Loki Cloud",
    means: "Room Loki sells, once prices and payments are open.",
  },
  {
    id: "offer",
    label: "Offer your machine",
    means: "Lend to your team, share on Orbis, or draft a listing.",
  },
];

export function MorePowerPage() {
  const params = useSearchParams();
  const router = useRouter();
  const preview = params.get("state");
  const { data, loading, error, refetch } = useFetch<MoreResponse>(
    preview === "loading" || preview === "error" ? null : "/api/compute/more",
  );

  const prices: LoadedPrices | null = data
    ? {
        read_at: data.prices.readAt,
        sources: data.prices.sources,
        hetzner_cloud: data.prices.servers,
        hetzner_gex: data.prices.gpuServers,
        lambda_1x: data.prices.gpusByHour,
        stale: data.prices.stale,
        staleLabel: data.prices.staleLabel,
        readAtDate: null,
      }
    : null;

  const setTab = (id: string) => {
    const next = new URLSearchParams(params.toString());
    next.set("tab", id);
    router.replace(`/compute/more?${next.toString()}`);
  };

  if (preview === "loading" || (loading && !data && preview !== "error")) {
    return (
      <PageLayout
        title="More power"
        subtitle="Loading prices…"
        back={{ href: "/compute", label: "Compute" }}
      >
        <div className="flex flex-col gap-3" role="status" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ui-card-shell min-h-24 p-4">
              <div className="h-4 w-1/3 rounded bg-surface-base" />
            </div>
          ))}
        </div>
      </PageLayout>
    );
  }

  if (preview === "error" || error || (!loading && !data)) {
    return (
      <PageLayout title="More power" back={{ href: "/compute", label: "Compute" }}>
        <EmptyState
          title="More power could not be read"
          action={
            <button type="button" className="ui-btn-primary min-h-11" onClick={refetch}>
              Try again
            </button>
          }
        >
          Nothing was bought or changed.
        </EmptyState>
      </PageLayout>
    );
  }

  if (!data || !prices) return null;

  const empty = preview === "empty";
  const open = data.marketplaceOpen;
  const tab = tabOf(params.get("tab"), open);
  const market = empty ? { ...data.market, listings: [], asks: [], mine: [] } : data.market;
  const sharingOpen = Boolean(data.sharingOpen);

  return (
    <PageLayout
      title="More power"
      subtitle={open ? "Use someone’s computer, or offer yours." : undefined}
      back={{ href: "/compute", label: "Compute" }}
    >
      <Segmented
        label="More power"
        value={tab}
        onChange={setTab}
        options={open ? TABS_OPEN : TABS_CLOSED}
      />

      {tab === "browse" && (
        <BrowseTab market={market} onOffer={() => setTab("offer")} onChange={refetch} />
      )}
      {tab === "offer" &&
        (open ? (
          <OfferTab market={market} sharingOpen={sharingOpen} onChange={refetch} />
        ) : (
          <OfferTabClosed
            market={market}
            sharingOpen={sharingOpen}
            drafts={data.offers}
            onChange={refetch}
          />
        ))}
      {tab === "cloud" && (
        <CloudTab offers={data.lokiCloud} salesOpen={data.salesOpen} onChange={refetch} />
      )}
      {tab === "rent" && (
        <RentTab
          prices={empty ? { ...prices, hetzner_cloud: [], hetzner_gex: [], lambda_1x: [] } : prices}
          empty={empty}
          staleLabel={data.prices.staleLabel}
          readAt={data.prices.readAt}
        />
      )}

      {(!open || tab === "rent" || tab === "cloud") && (
        <PerksSection
          perks={empty ? [] : data.perks}
          emailOptIn={data.emailOptIn}
          advice={data.perkAdvice}
          onChange={refetch}
        />
      )}
    </PageLayout>
  );
}

function RentTab({
  prices,
  empty,
  staleLabel,
  readAt,
}: {
  prices: LoadedPrices;
  empty: boolean;
  staleLabel: string | null;
  readAt: string;
}) {
  const servers = empty ? [] : prices.hetzner_cloud;
  return (
    <div className="flex flex-col gap-6">
      <p className="ui-mnext" role="status">
        <span>
          <strong>Loki is not suggesting you rent anything right now.</strong> Cleaning up and
          moving work come first. If that is not enough, pick a row, see its price, and decide.
        </span>
      </p>
      {servers.length === 0 && prices.hetzner_gex.length === 0 && prices.lambda_1x.length === 0 ? (
        <EmptyState title="No prices in the list">
          Refresh the price list, then open this page again.
        </EmptyState>
      ) : (
        <>
          <PriceGroup
            title="Servers"
            note={`Hetzner Cloud · euros a month, excl. VAT · sized like Falkenstein or bigger · ${servers.length} sizes`}
            readAt={readAt}
          >
            {servers.map((row) => (
              <PriceRow
                key={row.name}
                title={row.name}
                tags={[
                  row.name === "CX43" ? "Same size as Falkenstein" : null,
                  row.listed_not_available ? "Listed as not available" : null,
                ]}
                detail={`${row.cores} cores · ${row.ram_gb} GB memory · ${row.disk_gb} GB disk`}
                price={formatEur(row.month_eur_from)}
                unit="a month, from"
                href={row.url}
                provider="Hetzner"
                staleLabel={staleLabel}
              />
            ))}
          </PriceGroup>
          <PriceGroup
            title="GPU servers"
            note={`Hetzner · euros a month, excl. VAT · all ${prices.hetzner_gex.length} models`}
            readAt={readAt}
          >
            {prices.hetzner_gex.map((row) => (
              <PriceRow
                key={row.name}
                title={row.name}
                tags={[]}
                detail={`${row.gpu} · ${row.vram_gb} GB video memory · ${row.ram_gb} GB memory`}
                price={formatEur(row.month_eur)}
                unit={`a month · set-up ${formatEur(row.setup_eur)}`}
                href={row.url}
                provider="Hetzner"
                staleLabel={staleLabel}
              />
            ))}
          </PriceGroup>
          <PriceGroup
            title="GPUs by the hour"
            note={`Lambda · dollars per hour, plus tax · ${prices.lambda_1x.length} types`}
            readAt={readAt}
          >
            {prices.lambda_1x.map((row) => (
              <PriceRow
                key={row.name}
                title={row.name.replace(/^NVIDIA\s+/, "")}
                tags={[]}
                detail={`1 GPU · ${row.vram_gb} GB video memory · ${row.ram} memory`}
                price={formatUsd(row.usd_per_gpu_hour)}
                unit="per GPU hour"
                href={row.url}
                provider="Lambda"
                staleLabel={staleLabel}
              />
            ))}
          </PriceGroup>
        </>
      )}
      <p className="text-sm text-text-tertiary">
        Other companies and buying hardware: Price not checked. Euro and dollar prices are not
        converted, so each section is sorted on its own.
      </p>
      <p className="text-sm text-text-secondary">{sourceLine(prices)}</p>
    </div>
  );
}

function PriceGroup({
  title,
  note,
  readAt,
  children,
}: {
  title: string;
  note: string;
  readAt: string;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="ui-mgroup-title">
        {title} <WhereFrom of="compute-prices" readAt={readAt} />
      </h2>
      <p className="text-sm text-text-tertiary">{note}</p>
      <div className="flex flex-col gap-2">{children}</div>
    </section>
  );
}

function PriceRow({
  title,
  tags,
  detail,
  price,
  unit,
  href,
  provider,
  staleLabel,
}: {
  title: string;
  tags: Array<string | null>;
  detail: string;
  price: string;
  unit: string;
  href: string;
  provider: string;
  staleLabel: string | null;
}) {
  return (
    <article className="ui-mrow flex flex-col gap-3 p-4 md:flex-row md:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-medium text-text-primary">
          {title}{" "}
          {tags.filter(Boolean).map((tag) => (
            <span key={tag} className="ui-tag ml-1">
              {tag}
            </span>
          ))}
        </p>
        <p className="text-sm text-text-secondary">{detail}</p>
      </div>
      <p className="shrink-0 text-sm">
        <span className="font-medium text-text-primary">{price}</span>
        <span className="block text-text-tertiary">
          {unit}
          {staleLabel ? ` · ${staleLabel}` : ""}
        </span>
      </p>
      <a
        className="ui-btn-secondary min-h-11 shrink-0"
        href={href}
        target="_blank"
        rel="noreferrer"
      >
        Open {provider} <ExternalLink className="h-3 w-3" aria-hidden="true" />
      </a>
    </article>
  );
}
