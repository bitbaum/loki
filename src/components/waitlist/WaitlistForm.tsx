"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AuthCard,
  AuthField,
  AuthHeading,
  AuthInput,
  AuthSubmitButton,
} from "@/components/auth/AuthShell";
import { ROUTES } from "@/config/auth";
import {
  WAITLIST_HONEYPOT_FIELD,
  WAITLIST_COPY as COPY,
  WAITLIST_PRIVACY_HREF,
  WAITLIST_PRIVACY_LINE,
  type WaitlistLocale,
} from "@/config/waitlist";
import { postJson } from "@/lib/api/fetch";
import { rememberVisitor } from "@/lib/visitor-memory";

/**
 * "Join the Loki waitlist": one heading, one sentence, an email,
 * two optional fields, one button. Consent is the submit plus the emailed
 * link; nothing is pre-ticked. The honeypot is a field no person sees.
 */
export function WaitlistForm({
  locale,
  from = null,
}: {
  locale: WaitlistLocale;
  /** Where the person came from: "sign-in" when a sign-in found no account. */
  from?: string | null;
}) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [useCase, setUseCase] = useState("");
  const [trap, setTrap] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const privacy = WAITLIST_PRIVACY_LINE[locale];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setState("sending");
    try {
      const res = await postJson("/api/waitlist", {
        email,
        name: name || undefined,
        useCase: useCase || undefined,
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
      <AuthCard>
        <AuthHeading title={COPY.sentTitle} description={COPY.sentBody} />
        <p className="ui-auth-hint">
          <Link href="/" className="ui-auth-hint-link">
            Back to Loki
          </Link>
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard>
      <AuthHeading
        title={COPY.title}
        description={from === "sign-in" ? COPY.noAccountDescription : COPY.description}
      />
      <form onSubmit={submit} className="ui-auth-card" noValidate={false}>
        <AuthField label={COPY.emailLabel}>
          <AuthInput
            type="email"
            name="email"
            autoComplete="email"
            inputMode="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </AuthField>
        <AuthField label={COPY.nameLabel}>
          <AuthInput
            type="text"
            name="name"
            autoComplete="name"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </AuthField>
        <AuthField label={COPY.useCaseLabel} htmlFor="waitlist-use-case">
          <textarea
            id="waitlist-use-case"
            name="useCase"
            rows={3}
            maxLength={1000}
            className="ui-auth-input ui-waitlist-textarea"
            placeholder={COPY.useCasePlaceholder}
            value={useCase}
            onChange={(e) => setUseCase(e.target.value)}
          />
        </AuthField>
        {/* Honeypot: off-screen, out of the tab order and hidden from
            assistive tech. A person never fills it; a bot that does is
            answered as if it had joined, and nothing is stored. */}
        <div className="ui-waitlist-trap" aria-hidden="true">
          <label htmlFor="waitlist-website">{COPY.trapLabel}</label>
          <input
            id="waitlist-website"
            type="text"
            name={WAITLIST_HONEYPOT_FIELD}
            tabIndex={-1}
            autoComplete="off"
            value={trap}
            onChange={(e) => setTrap(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="ui-error">
            {error}
          </p>
        )}
        <AuthSubmitButton
          loading={state === "sending"}
          label={COPY.submit}
          loadingLabel={COPY.submitting}
        />
        <p className="ui-waitlist-privacy" lang={locale}>
          {privacy.text}{" "}
          <Link href={WAITLIST_PRIVACY_HREF} className="ui-auth-inline-link">
            {privacy.link}
          </Link>
        </p>
      </form>
      <p className="ui-auth-hint">
        {COPY.haveAccount}{" "}
        <Link href={ROUTES.SIGN_IN} className="ui-auth-hint-link">
          {COPY.signIn}
        </Link>
      </p>
    </AuthCard>
  );
}
