"use client";

import { AuthCard, AuthHeading, AuthSubmitButton } from "@/components/auth/AuthShell";
import { APP_NAME } from "@/config/brand";

/** "Maria Keller" → "Maria"; nothing usable → null, and no name is made up. */
export function firstNameOf(name: string | null | undefined): string | null {
  const first = (name ?? "").trim().split(/\s+/)[0] ?? "";
  // An email address or a handle is not a name to greet someone by.
  if (!first || first.includes("@") || first.length > 40) return null;
  return first;
}

/**
 * The first thing a new person sees after signing in (redesign PRD 6.1.1,
 * sheet `v5-onboarding-welcome-*`): a welcome that says what is about to
 * happen, before any form. Onboarding used to open on "Choose your handle".
 * One button; nothing is asked here.
 */
export function OnboardingWelcome({
  name,
  onStart,
}: {
  name: string | null | undefined;
  onStart: () => void;
}) {
  const first = firstNameOf(name);
  return (
    <>
      <AuthHeading
        title={first ? `Welcome to ${APP_NAME}, ${first}` : `Welcome to ${APP_NAME}`}
        description="Two quick things, then you can say what you want built."
      />
      <AuthCard>
        <AuthSubmitButton label="Let's start" onClick={onStart} />
        <p className="ui-auth-hint">About a minute. Nothing here is final.</p>
      </AuthCard>
    </>
  );
}
