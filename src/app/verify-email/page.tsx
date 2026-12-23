"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useSession } from "next-auth/react";
import {
  AuthCard,
  AuthField,
  AuthInput,
  AuthSubmitButton,
  AuthFooterLink,
  AuthHeading,
} from "@/components/auth/AuthShell";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { postJson } from "@/lib/api/fetch";
import { AUTH_COPY, ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";

function VerifyEmailInner() {
  const params = useSearchParams();
  const success = params.get("success") === "1";
  const error = params.get("error");

  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [reqError, setReqError] = useState("");

  async function handleResend(e: React.FormEvent) {
    e.preventDefault();
    setReqError("");
    setLoading(true);
    try {
      await postJson("/api/auth/resend-verification", { email });
      setSent(true);
    } catch {
      setReqError("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const { update } = useSession();
  useEffect(() => {
    if (success) void update();
  }, [success, update]);

  if (success) {
    return (
      <AuthPage>
        <AuthHeading
          title={AUTH_COPY.verify.successTitle}
          description={AUTH_COPY.verify.successDescription}
        />
        <AuthFooterLink href={ROUTES.APP_HOME}>Go to {APP_NAME} →</AuthFooterLink>
      </AuthPage>
    );
  }

  if (error === "invalid") {
    return (
      <AuthPage>
        <AuthHeading
          title={AUTH_COPY.verify.expiredTitle}
          description={AUTH_COPY.verify.expiredDescription}
        />
        {sent ? (
          <p className="ui-auth-hint-emphasis">
            Check your inbox — a new verification link is on the way.
          </p>
        ) : (
          <AuthCard>
            <form onSubmit={handleResend} className="space-y-3">
              <AuthField label="Email">
                <AuthInput
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                  autoFocus
                />
              </AuthField>
              {reqError && <p className="ui-error">{reqError}</p>}
              <AuthSubmitButton
                loading={loading}
                disabled={!email}
                label="Send new link →"
                loadingLabel="Sending…"
              />
            </form>
          </AuthCard>
        )}
        <AuthFooterLink href={ROUTES.SIGN_IN}>← Back to sign in</AuthFooterLink>
      </AuthPage>
    );
  }

  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Email"
          title="Check your email"
          body="We sent a link. Open it on this device to finish."
        />
      }
    >
      <AuthHeading title={AUTH_COPY.verify.title} description={AUTH_COPY.verify.description} />
      {sent ? (
        <p className="ui-auth-hint-emphasis">New link sent — check your inbox (and spam folder).</p>
      ) : (
        <>
          <p className="ui-auth-hint-emphasis mb-4">
            Didn&apos;t get it? Enter your email and we&apos;ll send another.
          </p>
          <AuthCard>
            <form onSubmit={handleResend} className="space-y-3">
              <AuthField label="Email">
                <AuthInput
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                />
              </AuthField>
              {reqError && <p className="ui-error">{reqError}</p>}
              <AuthSubmitButton
                loading={loading}
                disabled={!email}
                label="Send it again"
                loadingLabel="Sending…"
              />
            </form>
          </AuthCard>
        </>
      )}
      <AuthFooterLink href={ROUTES.SIGN_IN}>← Back to sign in</AuthFooterLink>
    </AuthPage>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense
      fallback={
        <AuthPage>
          <AuthHeading title="Check your email" description="This page is opening." />
        </AuthPage>
      }
    >
      <VerifyEmailInner />
    </Suspense>
  );
}
