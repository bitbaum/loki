"use client";

import { AuthRouteError } from "@/components/redesign/auth/AuthRouteStatus";

export default function Error({ reset }: { reset: () => void }) {
  return <AuthRouteError reset={reset} title="Check your email did not open" />;
}
