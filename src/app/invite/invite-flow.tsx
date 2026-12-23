"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { getJson, postJson } from "@/lib/api/fetch";
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import {
  AuthCard,
  AuthField,
  AuthInput,
  AuthSubmitButton,
  AuthHeading,
} from "@/components/auth/AuthShell";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { AuthState } from "@/components/redesign/auth/AuthState";
import { DictationField } from "@bitbaum/chatkit/react";
import { VISITOR_VOICE } from "@/components/composer/voice";

/** Where the address bar goes once the invite cookie holds the token. */
export const INVITE_CLEAN_PATH = "/invite";

/**
 * The invitation screen. Opened from the mailed link (/invite/<token>) or, on
 * a reload, from the invite cookie (/invite). Once the check has set the
 * httpOnly cookie, the token leaves the address bar and the history
 * (Skif DLE-24 S8): the cookie carries it from here on.
 */
export function InviteFlow({ token }: { token: string }) {
  const router = useRouter();

  const [status, setStatus] = useState<"loading" | "valid" | "expired" | "used">("loading");
  const [prefillEmail, setPrefillEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    getJson<{ valid: boolean; used: boolean; email?: string }>(`/api/invitations/${token}`)
      .then((data) => {
        if (data.valid && !data.used) {
          setStatus("valid");
          if (data.email) setPrefillEmail(data.email);
          // The cookie is set: drop the token from the URL and the history.
          if (window.location.pathname !== INVITE_CLEAN_PATH)
            window.history.replaceState(null, "", INVITE_CLEAN_PATH);
        } else {
          setStatus(data.used ? "used" : "expired");
        }
      })
      .catch(() => setStatus("expired"));
  }, [token]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await postJson(`/api/invitations/${token}/accept`, {
        name,
        password,
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Registration failed.");
        return;
      }

      const result = await signIn("user-password", {
        userId: data.userId,
        password,
        redirect: false,
      });
      if (result?.ok) {
        router.push(ROUTES.ONBOARDING);
      } else {
        router.push(ROUTES.SIGN_IN);
      }
    } catch {
      setError("Something went wrong.");
    } finally {
      setSubmitting(false);
    }
  }

  const heading = status === "loading" ? "Checking…" : "You're invited";
  const subheading =
    status === "loading"
      ? "Verifying your invitation link."
      : prefillEmail
        ? `Joining as ${prefillEmail}.`
        : `Create your ${APP_NAME} account.`;

  if (status === "used" || status === "expired") {
    return (
      <AuthState
        title={status === "used" ? "This invitation was used" : "This invitation has ended"}
        body={
          status === "used"
            ? "Somebody has already joined with it. If that was you, sign in."
            : "The link is incomplete, or its time is over. Ask the person who invited you for a new one, or join the waitlist."
        }
        main={
          status === "used"
            ? { href: ROUTES.SIGN_IN, label: "Sign in" }
            : { href: "/waitlist", label: "Join the waitlist" }
        }
        other={
          status === "used"
            ? { href: "/waitlist", label: "Join the waitlist" }
            : { href: ROUTES.SIGN_IN, label: "I have an account" }
        }
        aside={
          <AuthAside
            kicker="Invitation"
            title="This invitation cannot be used"
            body="Ask for a new invitation, join the waitlist, or sign in if you already have an account."
          />
        }
      />
    );
  }

  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Invitation"
          title="You're invited to Loki"
          body="Sign in to accept. The invitation works once, for the address it was sent to."
          points={[
            "The invitation is the way in while sign-up is paused.",
            "It is tied to one email address.",
            "If it has ended, ask for a new one or join the waitlist.",
          ]}
        />
      }
    >
      <AuthHeading title={heading} description={subheading} />

      {status === "valid" && (
        <AuthCard>
          <form onSubmit={handleSubmit} className="space-y-4">
            <AuthField label="Your name" htmlFor="invite-name">
              <DictationField
                id="invite-name"
                multiline={false}
                value={name}
                onValueChange={setName}
                ariaLabel="Your name"
                placeholder="e.g. Manu"
                inputProps={{ autoComplete: "name" }}
                required
                voice={VISITOR_VOICE}
              />
            </AuthField>

            {/* The invitation is for one address; it cannot be changed here. */}
            <AuthField label="Email">
              <AuthInput
                type="email"
                value={prefillEmail}
                disabled
                className="ui-auth-input-disabled"
              />
            </AuthField>

            <AuthField label="Password">
              <AuthInput
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                required
              />
            </AuthField>

            <AuthField label="Confirm password">
              <AuthInput
                type="password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat password"
                autoComplete="new-password"
                required
              />
            </AuthField>

            {error && <p className="ui-error">{error}</p>}

            <AuthSubmitButton
              loading={submitting}
              disabled={!name || !password || !confirm}
              label="Create account →"
              loadingLabel="Creating account…"
            />
          </form>
        </AuthCard>
      )}
    </AuthPage>
  );
}
