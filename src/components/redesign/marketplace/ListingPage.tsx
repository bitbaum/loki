"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DictationField } from "@bitbaum/chatkit/react";
import { LOKI_VOICE } from "@/components/composer/voice";
import { Fold } from "@/components/ui/fold";
import { PageLayout } from "@/components/ui/page-layout";
import { Section } from "@/components/ui/section-heading";
import { useSessionTimeZone } from "@/hooks/use-session-timezone";
import { postJson } from "@/lib/api/fetch";
import {
  chf,
  GUESTS_GET,
  lengthChoices,
  lengthWords,
  RULES_VERSION,
  totalRappen,
} from "@/lib/compute/market";
import type { AskView, ListingView } from "@/lib/compute/market-view";
import { formatViewerDateTime } from "@/lib/dates";
import { AskCard } from "./AskCard";
import { MarketError, RulesAgreement, RulesLine, sendMarket } from "./market-parts";

/** One computer on offer: what it is, whose it is, what it costs, and asking for it. */
export function ListingPage({
  listing,
  ask,
  emailConfirmed,
  agreed,
}: {
  listing: ListingView;
  /** What this person has going on it. */
  ask: AskView | null;
  emailConfirmed: boolean;
  agreed: boolean;
}) {
  const router = useRouter();
  const timeZone = useSessionTimeZone();
  return (
    <PageLayout
      title={listing.title}
      back={{ href: "/compute/more?tab=browse", label: "More power" }}
    >
      <div className="flex flex-col gap-1">
        <p className="text-xl font-semibold text-text-primary">{listing.priceWords}</p>
        <p className="text-sm text-text-secondary">
          From{" "}
          {listing.ownerHref ? (
            <Link href={listing.ownerHref} className="underline">
              {listing.owner}
            </Link>
          ) : (
            listing.owner
          )}{" "}
          · {listing.online ? "On now" : "Off now"} · up to {lengthWords(listing.maxHours)}
        </p>
      </div>

      <Section title="Good for">
        <p className="whitespace-pre-line text-base text-text-primary">{listing.goodFor}</p>
      </Section>

      <Section title="The computer">
        {listing.facts.length > 0 && (
          <dl className="ui-machine-facts">
            {listing.facts.map((fact) => (
              <Fragment key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </Fragment>
            ))}
          </dl>
        )}
        <p className="mt-2 text-sm text-text-tertiary">
          {listing.facts.length > 0
            ? `As reported by the computer, ${formatViewerDateTime(listing.reportedAt, timeZone)}`
            : "The computer has not reported what it is made of."}
        </p>
      </Section>

      <Section title="What you get">
        <ul className="list-disc space-y-1 pl-5 text-sm text-text-secondary">
          {GUESTS_GET.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </Section>

      {listing.mine ? (
        <Link href="/compute/more?tab=offer" className="ui-btn-secondary min-h-11 self-start">
          This is yours. Change it
        </Link>
      ) : ask ? (
        <Section title="Your request">
          <ul>
            <AskCard ask={ask} onChange={() => router.refresh()} />
          </ul>
        </Section>
      ) : (
        <div className="max-w-2xl">
          <AskForm
            listing={listing}
            emailConfirmed={emailConfirmed}
            agreed={agreed}
            onSent={() => router.refresh()}
          />
        </div>
      )}
      {!listing.mine && <Report id={listing.id} />}
      <RulesLine />
    </PageLayout>
  );
}

function AskForm({
  listing,
  emailConfirmed,
  agreed,
  onSent,
}: {
  listing: ListingView;
  emailConfirmed: boolean;
  agreed: boolean;
  onSent: () => void;
}) {
  const choices = lengthChoices(listing.price, listing.maxHours);
  const [hours, setHours] = useState(choices[0] ?? 1);
  const [note, setNote] = useState("");
  const [agreeing, setAgreeing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = totalRappen(listing.price, hours);

  const send = async () => {
    setBusy(true);
    const why = await sendMarket(
      postJson(`/api/compute/listings/${listing.id}/ask`, {
        hours,
        note: note.trim() || null,
        seen: listing.price,
        ...(agreeing ? { agreeTo: RULES_VERSION } : {}),
      }),
    );
    setBusy(false);
    setError(why);
    // Also after a refusal: the price or the offer may have changed.
    onSent();
  };

  if (!emailConfirmed)
    return (
      <p className="ui-mnext" role="status">
        <span>
          <strong>Confirm your email address to ask for this.</strong> Open the link in the mail
          Loki sent you, then come back.
        </span>
      </p>
    );
  return (
    <Section title="Ask to use it">
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label className="flex flex-col gap-1 text-sm text-text-secondary">
          For how long
          <select
            className="ui-input min-h-11"
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          >
            {choices.map((h) => (
              <option key={h} value={h}>
                {lengthWords(h)}
              </option>
            ))}
          </select>
        </label>
        <DictationField
          name="note"
          value={note}
          onValueChange={setNote}
          label="What you want to do with it"
          className="text-sm text-text-secondary"
          maxLength={400}
          rows={3}
          voice={LOKI_VOICE}
        />
        <p className="text-sm text-text-secondary">
          {total === 0
            ? "Free. The owner can see the work you run there, so send nothing secret."
            : `${chf(total)} in all, paid to ${listing.owner} on OrangeCat after they say yes. They can see the work you run there, so send nothing secret.`}
        </p>
        {!agreed && <RulesAgreement agreed={agreeing} onChange={setAgreeing} />}
        <MarketError>{error}</MarketError>
        <button
          type="submit"
          className="ui-btn-primary min-h-11"
          disabled={busy || (!agreed && !agreeing)}
        >
          {busy ? "Asking…" : "Ask to use it"}
        </button>
      </form>
    </Section>
  );
}

function Report({ id }: { id: string }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true);
    const why = await sendMarket(postJson(`/api/compute/listings/${id}/report`, { reason }));
    setBusy(false);
    setError(why);
    setSent(!why);
  };
  return (
    <Fold title="Something wrong with this listing?">
      {sent ? (
        <p className="text-sm text-text-secondary" role="status">
          Thank you. Loki’s owner will look at it.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <DictationField
            name="report"
            value={reason}
            onValueChange={setReason}
            label="What is wrong"
            className="text-sm text-text-secondary"
            maxLength={500}
            rows={2}
            voice={LOKI_VOICE}
          />
          <MarketError>{error}</MarketError>
          <button
            type="button"
            className="ui-btn-secondary min-h-11 self-start"
            disabled={busy || reason.trim().length < 3}
            onClick={() => void send()}
          >
            Report it
          </button>
        </div>
      )}
    </Fold>
  );
}
