"use client";

import { PersonalRouteError } from "@/components/redesign/personal/PersonalRouteError";

export default function EventsError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PersonalRouteError title="Events" {...props} />;
}
