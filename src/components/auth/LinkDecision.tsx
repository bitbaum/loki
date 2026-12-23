"use client";

import { useActionState } from "react";
import { StateCard, type StateWay } from "@/components/auth/StateCard";

/** What a link asks, before anything is decided (sheets p-link-a-*, v5-link-f-*). */
export type LinkAsk = {
  title: string;
  body: string;
  facts?: { label: string; value: string }[];
  /** The words that would be sent, when the action sends some. */
  text?: string;
  approve: string;
  decline: string;
  note: string;
};

/** What is so now: after a press, or because it was decided before. */
export type LinkOutcome = {
  title: string;
  body: string;
  main?: StateWay;
  other?: StateWay;
  /** Why it was declined: the choices, and the one already made. */
  reasons?: { code: string; label: string }[];
  chosen?: string | null;
};

/**
 * The page behind the Approve / Decline links in messages. Opening it decides
 * nothing: mail programs, chat apps and virus scanners open links to preview
 * them, and a preview must never answer for a person. Only a press, which is
 * a POST, decides. The forms work before the page's script has loaded.
 */
export function LinkDecision({
  decide,
  ask,
  outcome: before,
}: {
  decide: (last: LinkOutcome | null, form: FormData) => Promise<LinkOutcome>;
  ask: LinkAsk | null;
  outcome: LinkOutcome | null;
}) {
  const [after, act, pending] = useActionState(decide, null);
  const outcome = after ?? before;

  if (outcome) {
    return (
      <StateCard
        title={outcome.title}
        body={outcome.body}
        main={outcome.main}
        other={outcome.other}
      >
        {outcome.reasons && (
          <form action={act} className="ui-auth-choices" role="group" aria-label="Reason">
            {outcome.reasons.map((r) => (
              <button
                key={r.code}
                type="submit"
                name="reason"
                value={r.code}
                disabled={pending}
                className="ui-dlist-filter"
                aria-pressed={outcome.chosen === r.code}
              >
                {r.label}
              </button>
            ))}
          </form>
        )}
      </StateCard>
    );
  }
  if (!ask) return null;

  return (
    <StateCard title={ask.title} body={ask.body}>
      {ask.facts && ask.facts.length > 0 && (
        <dl className="ui-auth-facts">
          {ask.facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {ask.text && <p className="ui-auth-quote">{ask.text}</p>}
      <form action={act} className="ui-auth-ways">
        <button
          type="submit"
          name="decision"
          value="approve"
          disabled={pending}
          className="ui-auth-submit-btn"
        >
          {ask.approve}
        </button>
        <button
          type="submit"
          name="decision"
          value="decline"
          disabled={pending}
          className="ui-auth-secondary-btn"
        >
          {ask.decline}
        </button>
      </form>
      <p className="ui-auth-hint">{ask.note}</p>
    </StateCard>
  );
}
