"use client";

import { PersonalRouteError } from "@/components/redesign/personal/PersonalRouteError";

export default function HabitsError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PersonalRouteError title="Habits" {...props} />;
}
