"use client";

import { PersonalRouteError } from "@/components/redesign/personal/PersonalRouteError";

export default function GoalsError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PersonalRouteError title="Goals" {...props} />;
}
