"use client";

import { AppRouteError } from "@/components/redesign/app/route-error";

export default function SystemError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppRouteError title="Health" {...props} />;
}
