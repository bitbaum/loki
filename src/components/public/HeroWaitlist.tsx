"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { ROUTES } from "@/config/auth";
import {
  WAITLIST_COPY as COPY,
  WAITLIST_HONEYPOT_FIELD,
  WAITLIST_PRIVACY_HREF,
  WAITLIST_PRIVACY_LINE,
} from "@/config/waitlist";
import { postJson } from "@/lib/api/fetch";
import { PAUSED_LINE } from "@/lib/public-story";
import { rememberVisitor, useVisitor } from "@/lib/visitor-memory";

/**
 * The landing's one action while sign-ups are paused (redesign PRD 6.1.1,
 * sheets v5-landing-paused-*): an email and "Join the waitlist", here, where
 * the composer is when sign-ups are open. A composer that takes a sentence
 * and then says sign-up is paused asks for work it cannot use.
 *
 * It posts to the same route as the waitlist page and says the same words
 * after. The privacy line is under it because an email is collected here:
 * the sheet does not draw it, the rule (config/waitlist) does not allow
 * leaving it out.
 *
 * A browser that already joined, or that has signed in before, is told so and
 * not asked again (lib/visitor-memory). The form stays one tap away.
 */
export function HeroWaitlist({
  demo = false,
  closing = false,
}: {
  demo?: boolean;
  /**
   * In the block that ends a page: the field and the button only. The block
   * says why above it, and the header already offers Sign in.
   */
  closing?: boolean;
}) {
  const emailId = useId();
  const [email, setEmail] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const visitor = useVisitor();
  const [askAnyway, setAskAnyway] = useState(false);
  const privacy = WAITLIST_PRIVACY_LINE.en;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setState("sending");
    try {
      const res = await postJson("/api/waitlist", {
        email,
        [WAITLIST_HONEYPOT_FIELD]: trap || undefined,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? COPY.failed);
        setState("idle");
        return;
      }
      setState("sent");
      rememberVisitor("asked");
    } catch {
      setError(COPY.failedOffline);
      setState("idle");
    }
  }

  if (state === "sent") {
    return (
      <div className="ui-hero-waitlist" role="status">
        <p className="ui-hero-waitlist-sent">{COPY.sentTitle}</p>
        <p className="ui-hero-waitlist-note">{COPY.sentBody}</p>
      </div>
    );
  }

  if (visitor && !askAnyway) {
    const [title, body] = {
      asked: [COPY.sentTitle, COPY.askedBody],
      listed: [COPY.confirmedTitle, COPY.confirmedBody],
      account: [COPY.welcomeBack, COPY.welcomeBackBody],
    }[visitor];
    return (
      <div className="ui-hero-waitlist">
        <p className="ui-hero-waitlist-sent">{title}</p>
        <p className="ui-hero-waitlist-note">{body}</p>
        {visitor === "account" && (
          <Link href={ROUTES.SIGN_IN} className="ui-public-cta-lg">
            {COPY.signIn}
          </Link>
        )}
        <p className="ui-hero-waitlist-links">
          <button type="button" className="ui-public-text-link" onClick={() => setAskAnyway(true)}>
            {visitor === "account" ? COPY.submit : COPY.otherEmail}
          </button>
          {visitor !== "account" && !closing && (
            <Link href={ROUTES.SIGN_IN} className="ui-public-text-link">
              {COPY.haveAccount} {COPY.signIn}
            </Link>
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="ui-hero-waitlist">
      <form onSubmit={submit} className="ui-hero-waitlist-form">
        <label htmlFor={emailId} className="sr-only">
          {COPY.emailLabel}
        </label>
        <input
          id={emailId}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          required
          placeholder={COPY.emailPlaceholder}
          className="ui-hero-waitlist-input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <div className="ui-waitlist-trap" aria-hidden="true">
          <label htmlFor={`${emailId}-site`}>{COPY.trapLabel}</label>
          <input
            id={`${emailId}-site`}
            type="text"
            name={WAITLIST_HONEYPOT_FIELD}
            tabIndex={-1}
            autoComplete="off"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </div>
        <button type="submit" className="ui-public-cta-lg" disabled={state === "sending"}>
          {state === "sending" ? COPY.submitting : COPY.submit}
        </button>
      </form>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {!closing && <p className="ui-hero-waitlist-note">{PAUSED_LINE}</p>}
      <p className="ui-hero-waitlist-privacy">
        {privacy.text}{" "}
        <Link href={WAITLIST_PRIVACY_HREF} className="underline underline-offset-2">
          {privacy.link}
        </Link>
      </p>
      {!closing && (
        <p className="ui-hero-waitlist-links">
          <Link href={ROUTES.SIGN_IN} className="ui-public-text-link">
            {COPY.haveAccount} {COPY.signIn}
          </Link>
          {demo && (
            <Link href={ROUTES.SIGN_IN} className="ui-public-text-link">
              {COPY.exploreDemo}
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
