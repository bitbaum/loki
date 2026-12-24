"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import type { MarketplaceOfficeView } from "@/app/api/admin/marketplace/route";
import { LOKI_VOICE } from "@/components/composer/voice";
import { EmptyState } from "@/components/ui/empty-state";
import { FetchErrorState } from "@/components/ui/fetch-error-state";
import { Section } from "@/components/ui/section-heading";
import { useFetch } from "@/hooks/use-fetch";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import { formatViewerDateTime } from "@/lib/dates";

const ADDRESS = "/api/admin/marketplace";
type Act = (body: Record<string, unknown>) => Promise<string | null>;

/** Requests for Loki Cloud, what it costs, reported listings and every live one. */
export function MarketplaceOffice() {
  const { data, error, refetch } = useFetch<MarketplaceOfficeView>(ADDRESS);
  const timeZone = useSessionTimeZone();
  const act: Act = async (body) => {
    const res = await postJson(ADDRESS, body).catch(() => null);
    refetch();
    if (res?.ok) return null;
    const said = (await res?.json().catch(() => null)) as { error?: string } | null;
    return said?.error ?? "That did not go through. Try again.";
  };

  if (error && !data) return <FetchErrorState message={error} onRetry={refetch} />;
  if (!data) return <p className="text-sm text-text-secondary">Loading…</p>;
  const waiting = data.requests.filter((r) => r.state === "open");
  const answered = data.requests.filter((r) => r.state !== "open");
  return (
    <div className="flex flex-col gap-8">
      <p className="text-sm text-text-secondary">
        The marketplace is {data.marketplaceOpen ? "open" : "closed"}. Loki Cloud is{" "}
        {data.salesOpen ? "on sale" : "not on sale"}. Nothing here charges anyone.
      </p>

      {data.reports.length > 0 && (
        <Section title="Reported">
          <ul className="flex flex-col gap-3">
            {data.reports.map((r) => (
              <li key={r.id} className="ui-mrow gap-3 p-4">
                <p className="font-medium text-text-primary">{r.title}</p>
                <p className="text-sm text-text-primary">“{r.reason}”</p>
                <p className="text-sm text-text-tertiary">
                  {formatViewerDateTime(r.createdAt, timeZone)}
                </p>
                <OnePress
                  label="Done with this"
                  send={() => act({ do: "close-report", id: r.id })}
                />
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Asking for Loki Cloud">
        {waiting.length === 0 && <EmptyState>Nobody is waiting for an answer.</EmptyState>}
        <ul className="flex flex-col gap-3">
          {waiting.map((r) => (
            <li key={r.id} className="ui-mrow gap-3 p-4">
              <div>
                <p className="font-medium text-text-primary">{r.offer}</p>
                <p className="text-sm text-text-secondary">
                  {r.who}
                  {r.email && r.email !== r.who ? ` · ${r.email}` : ""} ·{" "}
                  {formatViewerDateTime(r.at, timeZone)}
                  {r.priceWords ? ` · saw ${r.priceWords}` : ""}
                </p>
              </div>
              {r.note && <p className="text-sm text-text-primary">“{r.note}”</p>}
              <WithWords
                label="Your message back"
                presses={[
                  {
                    label: "Say yes",
                    send: (message) => act({ do: "answer", id: r.id, accepted: true, message }),
                  },
                  {
                    label: "Say no",
                    send: (message) => act({ do: "answer", id: r.id, accepted: false, message }),
                  },
                ]}
              />
            </li>
          ))}
          {answered.slice(0, 10).map((r) => (
            <li key={r.id} className="text-sm text-text-secondary">
              {r.offer} · {r.who} · {r.state === "accepted" ? "yes" : "no"}: {r.answer}
            </li>
          ))}
        </ul>
      </Section>

      <Section title="What Loki Cloud costs">
        <ul className="flex flex-col gap-3">
          {data.offers.map((offer) => (
            <PriceRow key={`${offer.id}:${offer.words}`} offer={offer} act={act} />
          ))}
        </ul>
      </Section>

      <Section title="Listings">
        {data.listings.length === 0 && <EmptyState>Nothing is listed.</EmptyState>}
        <ul className="flex flex-col gap-3">
          {data.listings.map((l) => (
            <li key={l.id} className="ui-mrow gap-3 p-4">
              <div>
                <p className="font-medium text-text-primary">
                  {l.title}{" "}
                  {l.blocked !== null && <span className="ui-tag ml-1">Paused by you</span>}
                </p>
                <p className="text-sm text-text-secondary">
                  {l.owner} · {l.priceWords}
                  {l.payUrl ? ` · ${l.payUrl}` : ""}
                </p>
              </div>
              <p className="text-sm text-text-primary">{l.goodFor}</p>
              {l.blocked !== null ? (
                <>
                  <p className="text-sm text-text-secondary">“{l.blocked}”</p>
                  <OnePress label="Allow it again" send={() => act({ do: "allow", id: l.id })} />
                </>
              ) : (
                <WithWords
                  label="Why you pause it. Its owner reads this"
                  presses={[
                    {
                      label: "Pause it",
                      send: (why) => act({ do: "pause", id: l.id, why }),
                    },
                  ]}
                />
              )}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-sm text-text-tertiary">
          Pausing hides a listing and stops new access. Access that already started runs until it
          ends or one of the two ends it.
        </p>
      </Section>
    </div>
  );
}

function OnePress({ label, send }: { label: string; send: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="ui-btn-secondary min-h-11 self-start"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError(await send());
          setBusy(false);
        }}
      >
        {label}
      </button>
      {error && (
        <p className="text-sm text-status-warning" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** Words the other person reads, and the presses that send them. */
function WithWords({
  label,
  presses,
}: {
  label: string;
  presses: { label: string; send: (words: string) => Promise<string | null> }[];
}) {
  const [words, setWords] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-2">
      <DictationField
        name="words"
        value={words}
        onValueChange={setWords}
        label={label}
        className="text-sm text-text-secondary"
        maxLength={500}
        rows={2}
        voice={LOKI_VOICE}
      />
      <div className="flex flex-wrap gap-2">
        {presses.map((press) => (
          <button
            key={press.label}
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy || words.trim().length < 3}
            onClick={async () => {
              setBusy(true);
              setError(await press.send(words.trim()));
              setBusy(false);
            }}
          >
            {press.label}
          </button>
        ))}
      </div>
      {error && (
        <p className="text-sm text-status-warning" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PriceRow({ offer, act }: { offer: MarketplaceOfficeView["offers"][number]; act: Act }) {
  const [francs, setFrancs] = useState(offer.price ? String(offer.price.rappen / 100) : "");
  const [unit, setUnit] = useState<string>(offer.price?.unit ?? "month");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (price: { unit: string; rappen: number } | null) => {
    setBusy(true);
    setError(await act({ do: "price", offer: offer.id, price }));
    setBusy(false);
  };
  const rappen = Math.round(Number(francs.replace(",", ".")) * 100);
  return (
    <li className="ui-mrow gap-3 p-4">
      <div>
        <p className="font-medium text-text-primary">{offer.title}</p>
        <p className="text-sm text-text-secondary">{offer.words}</p>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text-secondary">
          Francs
          <input
            className="ui-input min-h-11"
            inputMode="decimal"
            value={francs}
            onChange={(e) => setFrancs(e.target.value)}
          />
        </label>
        <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm text-text-secondary">
          For
          <select
            className="ui-input min-h-11"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
          >
            <option value="hour">an hour</option>
            <option value="day">a day</option>
            <option value="month">a month</option>
          </select>
        </label>
        <button
          type="button"
          className="ui-btn-secondary min-h-11"
          disabled={busy || !Number.isInteger(rappen) || rappen < 1}
          onClick={() => void save({ unit, rappen })}
        >
          Set price
        </button>
        {offer.price && (
          <button
            type="button"
            className="ui-btn-ghost min-h-11"
            disabled={busy}
            onClick={() => void save(null)}
          >
            Price on request
          </button>
        )}
      </div>
      {error && (
        <p className="text-sm text-status-warning" role="alert">
          {error}
        </p>
      )}
    </li>
  );
}
