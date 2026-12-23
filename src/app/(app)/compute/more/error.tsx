"use client";

import { AppRouteError } from "@/components/redesign/app/route-error";

export default function MorePowerError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppRouteError title="More power" {...props} />;
}
