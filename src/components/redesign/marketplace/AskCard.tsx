"use client";

import { useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import type { AskAct } from "@/lib/compute/market";
import type { AskView } from "@/lib/compute/market-view";
import { formatViewerDateTime } from "@/lib/dates";
import { MarketError, sendMarket } from "./market-parts";

const ACTS: Record<AskAct, { label: string; tone: string }> = {
  accept: { label: "Say yes", tone: "ui-btn-primary min-h-11" },
  paid: { label: "The payment arrived", tone: "ui-btn-primary min-h-11" },
  decline: { label: "Say no", tone: "ui-btn-secondary min-h-11" },
  withdraw: { label: "Take it back", tone: "ui-btn-secondary min-h-11" },
  end: { label: "End access", tone: "ui-btn-secondary min-h-11" },
};

function standing(ask: AskView, until: string | null): string {
  const mine = ask.side === "guest";
  switch (ask.state) {
    case "asked":
      return mine
        ? `Waiting for ${ask.who} to answer.`
        : ask.cost === "Free"
          ? "If you say yes, access starts at once."
          : "If you say yes, they are told what to pay on your OrangeCat page.";
    case "accepted":
      return mine
        ? `${ask.who} said yes. Pay ${ask.cost} on their OrangeCat page and write “${ask.title}” with it. Your access starts when they say it arrived.`
        : `You said yes. Look on OrangeCat for ${ask.cost}. Access starts when you say it arrived.`;
    case "active":
      return mine ? `Yours to use until ${until}.` : `Has access until ${until}.`;
    case "declined":
      return mine ? `${ask.who} said no.` : "You said no.";
    case "withdrawn":
      return mine ? "You took this back." : "They took this back.";
    case "ended":
      return "Over.";
  }
}

/** One request, from either side: what it is, where it stands, what to do next. */
export function AskCard({ ask, onChange }: { ask: AskView; onChange: () => void }) {
  const timeZone = useSessionTimeZone();
  const [asking, setAsking] = useState<"decline" | "end" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (what: AskAct) => {
    setBusy(true);
    setError(
      await sendMarket(
        postJson(`/api/compute/asks/${ask.id}`, { do: what, reason: reason.trim() || null }),
      ),
    );
    setBusy(false);
    setAsking(null);
    onChange();
  };

  const until = ask.endsAt ? formatViewerDateTime(ask.endsAt, timeZone) : null;
  return (
    <li className="ui-mrow gap-3 p-4">
      <div className="min-w-0">
        <p className="font-medium text-text-primary">
          {ask.side === "owner" ? `${ask.who} · ${ask.title}` : ask.title}
        </p>
        <p className="text-sm text-text-secondary">
          {ask.length} · {ask.cost}
          {ask.side === "guest" && ` · from ${ask.who}`}
        </p>
      </div>
      {ask.note && <p className="text-sm text-text-primary">“{ask.note}”</p>}
      <p className="text-sm text-text-secondary">{standing(ask, until)}</p>
      {ask.answer && <p className="text-sm text-text-primary">“{ask.answer}”</p>}
      {asking === "decline" && (
        <DictationField
          name="reason"
          value={reason}
          onValueChange={setReason}
          label="Why not? You can leave this empty."
          className="text-sm text-text-secondary"
          maxLength={400}
          rows={2}
          voice={LOKI_VOICE}
        />
      )}
      <MarketError>{error}</MarketError>
      <div className="flex flex-wrap gap-2">
        {ask.payUrl && (
          <a
            className="ui-btn-primary min-h-11"
            href={ask.payUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            Pay on OrangeCat <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
        {ask.side === "guest" && ask.state === "active" && (
          <Link href="/compute" className="ui-btn-primary min-h-11">
            Open Compute
          </Link>
        )}
        {asking ? (
          <>
            <button
              type="button"
              className="ui-btn-danger min-h-11"
              disabled={busy}
              onClick={() => void act(asking)}
            >
              {asking === "decline" ? "Send the no" : "End it now"}
            </button>
            <button
              type="button"
              className="ui-btn-ghost min-h-11"
              disabled={busy}
              onClick={() => setAsking(null)}
            >
              Cancel
            </button>
          </>
        ) : (
          ask.acts.map((what) => (
            <button
              key={what}
              type="button"
              className={ACTS[what].tone}
              disabled={busy}
              onClick={() =>
                what === "decline" || what === "end" ? setAsking(what) : void act(what)
              }
            >
              {ACTS[what].label}
            </button>
          ))
        )}
      </div>
    </li>
  );
}
