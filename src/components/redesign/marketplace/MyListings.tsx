"use client";

import { useState } from "react";
import { DeleteButton } from "@/components/ui/delete-button";
import { deleteJson, patchJson } from "@/lib/api/fetch";
import { lengthWords, RULES_VERSION } from "@/lib/compute/market";
import type { MarketView, OwnListingView } from "@/lib/compute/market-view";
import { ListingEditor } from "./ListingEditor";
import { MarketError, RulesAgreement, sendMarket } from "./market-parts";

const STATE = { draft: "Draft", live: "Live", paused: "Paused" } as const;

/** This person's own listings, and the way to add one. */
export function MyListings({
  market,
  open,
  onChange,
}: {
  market: MarketView;
  /** The marketplace is open, so a listing can be published. */
  open: boolean;
  onChange: () => void;
}) {
  const [editing, setEditing] = useState<OwnListingView | "new" | null>(null);
  const canAdd = market.computers.some((c) => !c.listed);
  return (
    <div className="flex flex-col gap-3">
      {market.mine.length > 0 && (
        <ul className="flex flex-col gap-3">
          {market.mine.map((listing) => (
            <MyListing
              key={listing.id}
              listing={listing}
              open={open}
              agreed={market.agreed.includes("owner")}
              onEdit={() => setEditing(listing)}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
      {canAdd ? (
        <button
          type="button"
          className={`${market.mine.length > 0 ? "ui-btn-secondary" : "ui-btn-primary"} min-h-11 self-start`}
          onClick={() => setEditing("new")}
        >
          {open ? "Offer a computer" : "Prepare listing"}
        </button>
      ) : (
        market.computers.length === 0 && (
          <p className="text-sm text-text-secondary">
            Connect a computer you own on Compute first. Then you can offer it here.
          </p>
        )
      )}
      {editing && (
        <ListingEditor
          listing={editing === "new" ? null : editing}
          computers={market.computers}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChange();
          }}
        />
      )}
    </div>
  );
}

function MyListing({
  listing,
  open,
  agreed,
  onEdit,
  onChange,
}: {
  listing: OwnListingView;
  open: boolean;
  agreed: boolean;
  onEdit: () => void;
  onChange: () => void;
}) {
  const [agreeing, setAgreeing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const live = listing.state === "live" && listing.blocked === null;

  const send = async (request: Promise<Response>) => {
    setBusy(true);
    setError(await sendMarket(request));
    setBusy(false);
    onChange();
  };
  const address = `/api/compute/listings/${listing.id}`;
  return (
    <li className="ui-mrow gap-3 p-4">
      <div className="min-w-0">
        <p className="font-medium text-text-primary">
          {listing.title}{" "}
          <span className="ui-tag ml-1">
            {listing.blocked === null ? STATE[listing.state] : "Paused by Loki"}
          </span>
        </p>
        <p className="text-sm text-text-secondary">
          {listing.computer} · {listing.priceWords} · up to {lengthWords(listing.maxHours)}
        </p>
      </div>
      {listing.blocked && <p className="text-sm text-text-primary">“{listing.blocked}”</p>}
      {open && !live && listing.problem && (
        <p className="text-sm text-text-secondary">{listing.problem}</p>
      )}
      {open && !live && !listing.problem && !agreed && (
        <RulesAgreement agreed={agreeing} onChange={setAgreeing} />
      )}
      <MarketError>{error}</MarketError>
      <div className="flex flex-wrap items-center gap-2">
        {open && !live && !listing.problem && (
          <button
            type="button"
            className="ui-btn-primary min-h-11"
            disabled={busy || (!agreed && !agreeing)}
            onClick={() =>
              void send(
                patchJson(address, {
                  do: "publish",
                  ...(agreeing ? { agreeTo: RULES_VERSION } : {}),
                }),
              )
            }
          >
            Publish
          </button>
        )}
        {live && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => void send(patchJson(address, { do: "pause" }))}
          >
            Pause
          </button>
        )}
        <button type="button" className="ui-btn-secondary min-h-11" onClick={onEdit}>
          Edit
        </button>
        <DeleteButton
          label="Delete this listing?"
          triggerTitle="Delete listing"
          triggerLabel="Delete"
          triggerClassName="ui-btn-ghost min-h-11"
          onDelete={async () => {
            const why = await sendMarket(deleteJson(address));
            if (why) throw new Error(why);
            onChange();
          }}
        />
      </div>
    </li>
  );
}
