"use client";

import { AppRouteError } from "@/components/redesign/app/route-error";

export default function ComputeError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppRouteError title="Compute" {...props} />;
}
