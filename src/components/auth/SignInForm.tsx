"use client";

import { WAITLIST_PATH } from "@/lib/auth/signup-gate";
import { safeCallbackUrl } from "@/lib/auth/callback-url";
import { signIn } from "next-auth/react";
import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AUTH_COPY, fromSiteWidget, keepCallback, ROUTES } from "@/config/auth";
import { goAfterSignIn } from "@/lib/auth/after-sign-in";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/config/demo";
import {
  AuthCard,
  AuthField,
  AuthInput,
  AuthSubmitButton,
  AuthDivider,
  AuthHeading,
  AuthModeTabs,
  AuthSecondaryButton,
} from "@/components/auth/AuthShell";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { OAuthButtons, hasAnyOAuth } from "@/components/auth/OAuthButtons";
import {
  PasskeyButton,
  SignInLinkButton,
  TwoFactorStep,
  signInWithPassword,
} from "@/components/auth/SharedWaysIn";
import Link from "next/link";
import type { SignInMethods } from "@bitbaum/accountkit/auth";
import { LokiSignIn } from "@/components/auth/AccountKitAuth";
import { DEFAULT_AUTH_LABELS as L } from "@bitbaum/accountkit/auth/react";
import { signInSucceeded } from "@/lib/auth/sign-in-result";

type Mode = "email" | "owner";

function FormInner({
  githubEnabled,
  googleEnabled,
  twitterEnabled,
  orangecatEnabled,
  signinLabel,
  passkeyEnabled,
  magicLinkEnabled,
  localAuthEnabled,
  demoEnabled,
  signupsPaused,
  accountKit,
}: {
  githubEnabled: boolean;
  googleEnabled: boolean;
  twitterEnabled: boolean;
  orangecatEnabled: boolean;
  signinLabel: string | null;
  /** AccountKit runtime: passkeys and the second-factor step on this card. */
  passkeyEnabled: boolean;
  /** AccountKit runtime with account mail: the sign-in link. */
  magicLinkEnabled: boolean;
  localAuthEnabled: boolean;
  demoEnabled: boolean;
  /** Sign-ups are closed: the way in for someone new is the waitlist. */
  signupsPaused: boolean;
  /** AccountKit's own sign-in card (AUTH_RUNTIME=accountkit), or null on Auth.js. */
  accountKit: SignInMethods | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  // A place on this site, never an auth page, old addresses mapped
  // (lib/auth/callback-url).
  const safeCallback = safeCallbackUrl(searchParams.get("callbackUrl"), ROUTES.APP_HOME);
  // For someone with no account: creating one, or the waitlist while
  // sign-ups are paused (redesign PRD 6.1.1 "Found live" item 6). The link
  // said "Create an account" and led to a page that sent them on to the
  // waitlist.
  const newHere = signupsPaused
    ? { href: `${WAITLIST_PATH}?from=sign-in`, label: "Join the waitlist" as string | undefined }
    : {
        href: keepCallback(ROUTES.SIGN_UP, safeCallback, ROUTES.APP_HOME),
        label: undefined as string | undefined,
      };

  const urlError = searchParams.get("error");
  const urlErrorMsg =
    urlError === "OAuthAccountNotLinked"
      ? "This email is already registered with a different sign-in method. Sign in with that method first, then connect OrangeCat under Settings → Account."
      : urlError === "link"
        ? "That sign-in link has expired or was already used. Ask for a new one below."
        : urlError === "AccessDenied"
          ? "Access was denied. Please try again."
          : urlError
            ? "Sign-in failed. Please try again."
            : "";

  const [mode, setMode] = useState<Mode>("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [ownerPwd, setOwnerPwd] = useState("");
  const [error, setError] = useState(urlErrorMsg);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [demoError, setDemoError] = useState("");
  const [twoFactor, setTwoFactor] = useState(false);
  const [otherWays, setOtherWays] = useState(false);
  const signedIn = () => goAfterSignIn(router.push, safeCallback);

  async function handleEmailPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    if (passkeyEnabled) {
      // AccountKit runtime: straight to AccountKit, so the second factor can
      // follow on this card (the compat layer has no step for it).
      const outcome = await signInWithPassword(email, password);
      setLoading(false);
      if (outcome === "signed-in") signedIn();
      else if (outcome === "two-factor") setTwoFactor(true);
      else setError(outcome);
      return;
    }
    const res = await signIn("email-password", { email, password, redirect: false });
    setLoading(false);
    if (signInSucceeded(res)) {
      goAfterSignIn(router.push, safeCallback);
    } else {
      setError("Incorrect email or password.");
    }
  }

  async function handleOwnerPassword(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const res = await signIn("local", { password: ownerPwd, redirect: false });
    setLoading(false);
    if (signInSucceeded(res)) {
      goAfterSignIn(router.push, safeCallback);
    } else {
      setError("Wrong owner password.");
    }
  }

  // The demo is the same email+password provider as everyone else — no special
  // sign-in path to keep secure, and the credentials are public by design (they
  // are printed below the button). What makes the demo safe is the sandbox in
  // src/config/demo.ts, not secrecy about how to get in.
  async function handleDemo() {
    setDemoError("");
    setDemoLoading(true);
    const res = await signIn("email-password", {
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      redirect: false,
    });
    setDemoLoading(false);
    if (signInSucceeded(res)) goAfterSignIn(router.push, safeCallback);
    else setDemoError("The demo is being reset — try again in a moment.");
  }

  function switchMode(next: Mode) {
    setMode(next);
    setError("");
  }

  const oauthFlags = {
    orangecatEnabled,
    signinLabel,
    githubEnabled,
    googleEnabled,
    twitterEnabled,
  };

  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Sign in"
          title="One account for Loki, OrangeCat and Solon"
          body="Continue with OrangeCat first. GitHub, Google and email stay on this card."
          points={[
            "OrangeCat is the first choice: one account across the stack.",
            "GitHub, Google and email stay on the same card.",
            "New here? Join the waitlist while sign-up is paused.",
          ]}
        />
      }
    >
      <AuthHeading title={L.signIn} description="One account for Loki, OrangeCat and Solon." />
      {fromSiteWidget(safeCallback) && <p className="ui-auth-hint">{AUTH_COPY.fromSite.signIn}</p>}
      {urlErrorMsg && mode === "email" && !accountKit ? (
        <p role="alert" className="ui-error">
          {urlErrorMsg === "Sign-in failed. Please try again."
            ? "That did not work. Try again, or choose another way to sign in."
            : urlErrorMsg}
        </p>
      ) : null}

      {/* Mode tabs — only show owner key tab when LOCAL_AUTH_PASSWORD is configured */}
      {localAuthEnabled && (
        <AuthModeTabs
          tabs={[
            { id: "email", label: "Email" },
            { id: "owner", label: "Owner key" },
          ]}
          active={mode}
          onChange={(id) => switchMode(id as Mode)}
        />
      )}

      {mode === "email" && accountKit ? (
        <AuthCard>
          <LokiSignIn
            methods={accountKit}
            next={safeCallback}
            signUpHref={newHere.href}
            signUpLabel={newHere.label}
            initialError={Boolean(urlError)}
          />
        </AuthCard>
      ) : mode === "email" && twoFactor ? (
        <AuthCard>
          <TwoFactorStep
            onSignedIn={signedIn}
            onBack={() => {
              setTwoFactor(false);
              setPassword("");
            }}
          />
        </AuthCard>
      ) : mode === "email" ? (
        <AuthCard>
          {hasAnyOAuth(oauthFlags) && (
            <div className="space-y-2">
              <OAuthButtons flags={oauthFlags} callbackUrl={safeCallback} />
            </div>
          )}
          {hasAnyOAuth(oauthFlags) && <AuthDivider label={L.orEmail} />}

          <form onSubmit={handleEmailPassword} className="space-y-3">
            <AuthField label={L.email}>
              <AuthInput
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </AuthField>
            {magicLinkEnabled && !otherWays ? (
              <>
                <SignInLinkButton
                  email={email}
                  callbackUrl={safeCallback}
                  label="Email me a sign-in link"
                />
                <AuthField label={L.password} htmlFor="password">
                  <AuthInput
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    autoComplete="current-password"
                    className="hidden"
                    tabIndex={-1}
                    aria-hidden
                  />
                </AuthField>
              </>
            ) : (
              <>
                <AuthField label={L.password} htmlFor="password">
                  <AuthInput
                    id="password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Your password"
                    autoComplete="current-password"
                    required
                  />
                </AuthField>
                {error && (
                  <p role="alert" className="ui-error">
                    {error}
                  </p>
                )}
                <AuthSubmitButton loading={loading} label={L.signIn} loadingLabel="Signing in…" />
                {magicLinkEnabled && <SignInLinkButton email={email} callbackUrl={safeCallback} />}
                <Link href={ROUTES.FORGOT_PASSWORD} className="ui-auth-secondary-btn">
                  {L.recovery?.forgot ?? "Forgot your password?"}
                </Link>
              </>
            )}
            {magicLinkEnabled && !otherWays && error && (
              <p role="alert" className="ui-error">
                {error}
              </p>
            )}
            <p className="ui-auth-hint">
              Other ways:{" "}
              <button
                type="button"
                className="ui-auth-hint-link"
                onClick={() => setOtherWays((open) => !open)}
              >
                {passkeyEnabled ? "passkey, password" : "password"}
              </button>
            </p>
            {otherWays && passkeyEnabled && <PasskeyButton onSignedIn={signedIn} />}
            <p className="ui-auth-hint">
              {signupsPaused ? "New here?" : L.noAccount}{" "}
              <Link href={newHere.href} className="ui-auth-hint-link">
                {newHere.label ?? L.createAccount}
              </Link>
            </p>
          </form>
        </AuthCard>
      ) : (
        <AuthCard>
          <p className="ui-auth-owner-note">
            Use the owner password set in{" "}
            <code className="ui-auth-inline-code">LOCAL_AUTH_PASSWORD</code>.
          </p>
          <form onSubmit={handleOwnerPassword} className="space-y-3">
            <AuthField label="Owner password">
              <AuthInput
                id="owner-password"
                type="password"
                value={ownerPwd}
                onChange={(e) => setOwnerPwd(e.target.value)}
                placeholder="Enter owner password"
                autoComplete="current-password"
                autoFocus
              />
            </AuthField>
            {error && (
              <p role="alert" className="ui-error">
                {error}
              </p>
            )}
            <AuthSubmitButton
              loading={loading}
              disabled={!ownerPwd}
              label="Sign in as owner →"
              loadingLabel="Signing in…"
            />
          </form>
        </AuthCard>
      )}

      {/* The demo is the one other way in, so it is one secondary button
          under the form — not a filled button above it competing with Sign
          in. A visitor from an essay still finds it on the first screen. */}
      {demoEnabled && mode === "email" && (
        <div className="ui-auth-demo">
          <AuthDivider label="or" />
          <AuthSecondaryButton type="button" onClick={handleDemo} disabled={demoLoading}>
            {demoLoading ? "Opening the demo…" : "Explore the demo"}
          </AuthSecondaryButton>
          {demoError && <p className="ui-error">{demoError}</p>}
          <p className="ui-auth-demo-note">
            No account needed. A sample workspace with real history — starting agents and sending
            messages are switched off. It resets every night.
          </p>
        </div>
      )}
    </AuthPage>
  );
}

export function SignInForm({
  githubEnabled,
  googleEnabled,
  twitterEnabled,
  orangecatEnabled,
  signinLabel,
  passkeyEnabled,
  magicLinkEnabled,
  localAuthEnabled,
  demoEnabled,
  signupsPaused = false,
  accountKit = null,
}: {
  githubEnabled: boolean;
  googleEnabled: boolean;
  twitterEnabled: boolean;
  orangecatEnabled: boolean;
  signinLabel: string | null;
  /** AccountKit runtime: passkeys and the second-factor step on this card. */
  passkeyEnabled: boolean;
  /** AccountKit runtime with account mail: the sign-in link. */
  magicLinkEnabled: boolean;
  localAuthEnabled: boolean;
  demoEnabled: boolean;
  signupsPaused?: boolean;
  accountKit?: SignInMethods | null;
}) {
  return (
    <Suspense>
      <FormInner
        githubEnabled={githubEnabled}
        googleEnabled={googleEnabled}
        twitterEnabled={twitterEnabled}
        orangecatEnabled={orangecatEnabled}
        signinLabel={signinLabel}
        passkeyEnabled={passkeyEnabled}
        magicLinkEnabled={magicLinkEnabled}
        localAuthEnabled={localAuthEnabled}
        demoEnabled={demoEnabled}
        signupsPaused={signupsPaused}
        accountKit={accountKit}
      />
    </Suspense>
  );
}
