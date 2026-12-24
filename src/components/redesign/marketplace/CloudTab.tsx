"use client";

import { useState } from "react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { postJson } from "@/lib/api/fetch";

export type CloudOffer = {
  id: string;
  title: string;
  detail: string;
  priceLabel: string;
  /** This person's newest request for it, if there is one. */
  asked: { state: string; answer: string | null; priceWords: string | null }[];
};

type Props = { offers: CloudOffer[]; salesOpen: boolean; onChange: () => void };

/** Room Loki itself offers. A person answers each request; nothing charges. */
export function CloudTab({ offers, salesOpen, onChange }: Props) {
  return (
    <div className="flex flex-col gap-3">
      <p className="ui-mnext" role="status">
        <span>
          {salesOpen ? (
            <>
              <strong>Loki runs it for you.</strong> Say what you need. A person answers, and you
              agree on it before anything costs money.
            </>
          ) : (
            <>
              <strong>Not on sale yet.</strong> Loki Cloud sells room once prices are set and
              payments open. Choose tells the owner someone wants this. Nothing is charged.
            </>
          )}
        </span>
      </p>
      {offers.map((offer) => (
        <Offer key={offer.id} offer={offer} salesOpen={salesOpen} onChange={onChange} />
      ))}
      <p className="text-sm text-text-tertiary">Loki never spends money without your yes.</p>
    </div>
  );
}

function Offer({
  offer,
  salesOpen,
  onChange,
}: {
  offer: CloudOffer;
  salesOpen: boolean;
  onChange: () => void;
}) {
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [asked] = offer.asked;
  const waiting = asked?.state === "open";

  const choose = async () => {
    setBusy(true);
    const res = await postJson("/api/compute/choose", { offerId: offer.id, note }).catch(
      () => null,
    );
    const body = (await res?.json().catch(() => null)) as {
      message?: string;
      error?: string;
    } | null;
    setMessage(body?.message ?? body?.error ?? "That did not go through. Try again.");
    setBusy(false);
    if (res?.ok) {
      setWriting(false);
      setNote("");
      onChange();
    }
  };

  return (
    <article className="ui-mrow flex flex-col gap-3 p-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="min-w-0 flex-1">
          <p className="font-medium text-text-primary">{offer.title}</p>
          <p className="text-sm text-text-secondary">{offer.detail}</p>
        </div>
        <p className="text-sm text-text-secondary">{offer.priceLabel}</p>
        {!writing && !waiting && (
          <button
            type="button"
            className="ui-btn-secondary min-h-11"
            disabled={busy}
            onClick={() => (salesOpen ? setWriting(true) : void choose())}
          >
            {salesOpen ? "Ask for it" : "Choose"}
          </button>
        )}
      </div>
      {writing && (
        <>
          <DictationField
            name="note"
            value={note}
            onValueChange={setNote}
            label="What you need it for, and for how long"
            className="text-sm text-text-secondary"
            maxLength={400}
            rows={3}
            voice={LOKI_VOICE}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="ui-btn-primary min-h-11"
              disabled={busy}
              onClick={() => void choose()}
            >
              {busy ? "Sending…" : "Send"}
            </button>
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              onClick={() => setWriting(false)}
            >
              Cancel
            </button>
          </div>
        </>
      )}
      {message ? (
        <p className="text-sm text-text-secondary" role="status">
          {message}
        </p>
      ) : (
        asked && (
          <p className="text-sm text-text-primary">
            {waiting
              ? "You asked for this. The answer comes to your Inbox."
              : `${asked.state === "accepted" ? "Yes" : "No"}: ${asked.answer ?? ""}`}
          </p>
        )
      )}
    </article>
  );
}
