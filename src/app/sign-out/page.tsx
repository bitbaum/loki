"use client";

import { signOut } from "next-auth/react";
import { useEffect } from "react";
import { AuthHeading, AuthLoadingCenter } from "@/components/auth/AuthShell";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { ROUTES } from "@/config/auth";

export default function SignOutPage() {
  useEffect(() => {
    // A sign-out that began on the studio site ends there (/studio/left).
    const studio = new URLSearchParams(window.location.search).get("then") === "studio";
    // Signing out ends on a page that says it worked (/signed-out), not on
    // the sign-in form.
    signOut({ callbackUrl: studio ? "/studio/left" : ROUTES.SIGNED_OUT });
  }, []);

  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Sign out"
          title="Signing out"
          body="This device is being signed out. The next page says when it is done."
        />
      }
    >
      <AuthHeading title="Signing out…" description="One moment." />
      <AuthLoadingCenter />
    </AuthPage>
  );
}
