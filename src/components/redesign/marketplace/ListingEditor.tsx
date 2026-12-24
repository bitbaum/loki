"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { DetailSheet } from "@/components/ui/detail-sheet";
import { Segmented } from "@/components/ui/segmented";
import { patchJson, postJson } from "@/lib/api/fetch";
import { lengthWords, priceUnitOf, type PriceUnit } from "@/lib/compute/market";
import type { MarketView, OwnListingView } from "@/lib/compute/market-view";
import { MarketError, sendMarket } from "./market-parts";

const LIMITS = [1, 4, 8, 24, 72, 168, 336, 720];

/** Offer a computer, or change what is offered. Saving never publishes. */
export function ListingEditor({
  listing,
  computers,
  onClose,
  onSaved,
}: {
  /** Null: a new one. */
  listing: OwnListingView | null;
  computers: MarketView["computers"];
  onClose: () => void;
  onSaved: () => void;
}) {
  const free = computers.filter((c) => !c.listed);
  const [computer, setComputer] = useState(free[0]?.id ?? "");
  const [title, setTitle] = useState(listing?.title ?? "");
  const [goodFor, setGoodFor] = useState(listing?.goodFor ?? "");
  const [maxHours, setMaxHours] = useState(listing?.maxHours ?? 24);
  const [unit, setUnit] = useState<PriceUnit>(listing?.price.unit ?? "free");
  const [francs, setFrancs] = useState(
    listing && listing.price.rappen > 0 ? String(listing.price.rappen / 100) : "",
  );
  const [payUrl, setPayUrl] = useState(listing?.payUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const limits = [...new Set([...LIMITS, listing?.maxHours ?? 24])]
    .sort((a, b) => a - b)
    .filter((h) => unit !== "day" || h % 24 === 0);

  const save = async () => {
    const amount = Number(francs.replace(",", "."));
    const body = {
      title,
      goodFor,
      maxHours,
      price: {
        unit,
        rappen: unit === "free" || !Number.isFinite(amount) ? 0 : Math.round(amount * 100),
      },
      payUrl: unit === "free" ? null : payUrl.trim() || null,
    };
    setBusy(true);
    const why = await sendMarket(
      listing
        ? patchJson(`/api/compute/listings/${listing.id}`, { do: "edit", ...body })
        : postJson("/api/compute/listings", { computer, ...body }),
    );
    setBusy(false);
    setError(why);
    if (!why) onSaved();
  };

  return (
    <DetailSheet
      title={listing ? "Change your listing" : "Offer a computer"}
      subtitle={listing ? listing.computer : "Only you see it until you publish it"}
      onClose={onClose}
      size="lg"
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {!listing && (
          <label className="flex flex-col gap-1 text-sm text-text-secondary">
            Which computer
            <select
              className="ui-input min-h-11"
              value={computer}
              onChange={(e) => setComputer(e.target.value)}
            >
              {free.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.line ? `${c.name} (${c.line})` : c.name}
                </option>
              ))}
            </select>
            <span className="text-xs text-text-tertiary">
              Others see what it reports about itself, not its name.
            </span>
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm text-text-secondary">
          Title
          <input
            className="ui-input min-h-11"
            value={title}
            maxLength={80}
            required
            placeholder="Fast PC with lots of memory"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <DictationField
          name="goodFor"
          value={goodFor}
          onValueChange={setGoodFor}
          label="What it is good for. Guests cannot use the graphics card yet."
          className="text-sm text-text-secondary"
          maxLength={400}
          rows={3}
          voice={LOKI_VOICE}
        />
        <Segmented
          label="Price"
          value={unit}
          onChange={(id) => {
            const next = priceUnitOf(id);
            setUnit(next);
            if (next === "day" && maxHours % 24 !== 0) setMaxHours(24);
          }}
          options={[
            { id: "free", label: "Free", means: "You lend it, no money involved." },
            { id: "hour", label: "Per hour", means: "They pay you, before access starts." },
            { id: "day", label: "Per day", means: "They pay you, before access starts." },
          ]}
        />
        {unit !== "free" && (
          <>
            <label className="flex flex-col gap-1 text-sm text-text-secondary">
              {unit === "hour" ? "Francs an hour" : "Francs a day"}
              <input
                className="ui-input min-h-11"
                inputMode="decimal"
                value={francs}
                required
                placeholder="2.50"
                onChange={(e) => setFrancs(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm text-text-secondary">
              Your page on OrangeCat
              <input
                className="ui-input min-h-11"
                type="url"
                value={payUrl}
                placeholder="https://orangecat.ch/…"
                onChange={(e) => setPayUrl(e.target.value)}
              />
              <span className="text-xs text-text-tertiary">
                People pay you there. Loki never touches the money.
              </span>
            </label>
          </>
        )}
        <label className="flex flex-col gap-1 text-sm text-text-secondary">
          Longest time for one person
          <select
            className="ui-input min-h-11"
            value={maxHours}
            onChange={(e) => setMaxHours(Number(e.target.value))}
          >
            {limits.map((h) => (
              <option key={h} value={h}>
                {lengthWords(h)}
              </option>
            ))}
          </select>
        </label>
        <MarketError>{error}</MarketError>
        <button type="submit" className="ui-btn-primary min-h-11" disabled={busy}>
          {busy ? "Saving…" : listing ? "Save changes" : "Save draft"}
        </button>
      </form>
    </DetailSheet>
  );
}
