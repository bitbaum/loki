"use client";

import { AuthHeading, AuthLoadingCenter } from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { AuthState } from "@/components/redesign/auth/AuthState";

export function AuthRouteLoading({ title = "One moment" }: { title?: string }) {
  return (
    <AuthPage>
      <AuthHeading title={title} description="This page is opening." />
      <AuthLoadingCenter />
    </AuthPage>
  );
}

export function AuthRouteError({
  reset,
  title = "This page did not open",
}: {
  reset: () => void;
  title?: string;
}) {
  return (
    <AuthState
      title={title}
      body="Nothing was changed. Try again, or go back to the start."
      main={{ href: "/", label: "Go home" }}
    >
      <button type="button" onClick={reset} className="ui-auth-submit-btn ui-auth-way">
        Try again
      </button>
    </AuthState>
  );
}
