"use client";

import { AuthRouteError } from "@/components/redesign/auth/AuthRouteStatus";

export default function SignedOutError({ reset }: { reset: () => void }) {
  return <AuthRouteError reset={reset} title="This page did not open" />;
}
