"use client";

import { AuthRouteError } from "@/components/redesign/auth/AuthRouteStatus";

export default function SignOutError({ reset }: { reset: () => void }) {
  return <AuthRouteError reset={reset} title="Sign-out did not finish" />;
}
