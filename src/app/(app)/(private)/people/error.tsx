"use client";

import { PersonalRouteError } from "@/components/redesign/personal/PersonalRouteError";

export default function PeopleError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <PersonalRouteError title="People" {...props} />;
}
