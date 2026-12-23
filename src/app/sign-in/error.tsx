"use client";

import { AuthRouteError } from "@/components/redesign/auth/AuthRouteStatus";

export default function SignInError({ reset }: { reset: () => void }) {
  return <AuthRouteError reset={reset} title="Sign-in did not open" />;
}
