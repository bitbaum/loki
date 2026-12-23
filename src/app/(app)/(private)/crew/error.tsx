"use client";

import { PersonalRouteError } from "@/components/redesign/personal/PersonalRouteError";

export default function CrewError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PersonalRouteError title="Crew" {...props} />;
}
