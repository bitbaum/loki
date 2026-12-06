"use client";

/**
 * The six-digit code of the sign-in link's email, under "we sent a link":
 * for someone who opened the mail on another device than the one that asked.
 * Shown only when the link request said the mail carries a code; the rules
 * are lib/auth/sign-in-code.
 */
import { useState } from "react";
import { DEFAULT_AUTH_LABELS as L, authErrorText } from "@bitbaum/accountkit/auth/react";
import { AuthField, AuthInput, AuthSubmitButton } from "@/components/auth/AuthShell";
import { ROUTES } from "@/config/auth";
import {
  SIGN_IN_CODE_LENGTH,
  SIGN_IN_CODE_PATTERN,
  afterSignInCode,
  isCompleteSignInCode,
  signInCodeDigits,
  signInWithEmailCode,
  type SignInCodeClient,
} from "@/lib/auth/sign-in-code";
import { sharedAuthClient } from "@/lib/auth/shared/client";

type AuthError = Parameters<typeof authErrorText>[1];

export function SignInCodeField({
  email,
  next,
}: {
  /** The address the link was sent to, exactly as it was sent. */
  email: string;
  /** Where the link would have gone. */
  next: string;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (busy || !isCompleteSignInCode(code)) return;
    setBusy(true);
    setError("");
    const outcome = await signInWithEmailCode(
      sharedAuthClient as unknown as SignInCodeClient,
      email,
      code,
    );
    if (outcome.kind === "error") {
      setError(authErrorText(L, outcome.error as AuthError) ?? L.errors.generic);
      setBusy(false);
      return;
    }
    // A full navigation, as the link itself is: the new session is read fresh.
    window.location.assign(afterSignInCode(outcome.kind, next, ROUTES.SIGN_IN));
  }

  // Not a form of its own: Loki's link button, and so this field, sits inside the
  // password form, and a form inside a form submits the outer one. Enter in
  // the field continues with the code instead.
  return (
    <div className="space-y-3">
      <AuthField label={L.codePrompt ?? "Code from the email"} htmlFor="acct-sign-in-code">
        <AuthInput
          id="acct-sign-in-code"
          value={code}
          onChange={(e) => setCode(signInCodeDigits(e.target.value))}
          // The mail prints "123 456": seven characters, which maxLength would cut to "123 45".
          onPaste={(e) => {
            e.preventDefault();
            setCode(signInCodeDigits(e.clipboardData.getData("text")));
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void submit();
          }}
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern={SIGN_IN_CODE_PATTERN}
          maxLength={SIGN_IN_CODE_LENGTH}
        />
      </AuthField>
      {error && (
        <p role="alert" className="ui-error">
          {error}
        </p>
      )}
      <AuthSubmitButton
        loading={busy}
        disabled={!isCompleteSignInCode(code)}
        label="Continue"
        loadingLabel="Checking the code…"
        onClick={() => void submit()}
      />
    </div>
  );
}
