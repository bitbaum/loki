"use client";

import { signOut } from "next-auth/react";
import { useEffect } from "react";
import { AuthHeading, AuthLoadingCenter } from "@/components/auth/AuthShell";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { ROUTES } from "@/config/auth";

export default function SignOutPage() {
  useEffect(() => {
    // A sign-out that began on the studio site ends there (/studio/left).
    const studio = new URLSearchParams(window.location.search).get("then") === "studio";
    // Signing out ends on a page that says it worked (/signed-out), not on
    // the sign-in form.
    void import("@/lib/end-remote-sessions").then(({ endRemoteSessionsThen }) =>
      endRemoteSessionsThen(() => {
        signOut({ callbackUrl: studio ? "/studio/left" : ROUTES.SIGNED_OUT });
      }),
    );
  }, []);

  return (
    <AuthPage>
      <AuthHeading title="Signing out…" description="One moment." />
      <AuthLoadingCenter />
    </AuthPage>
  );
}
