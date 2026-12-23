"use client";

import { AppRouteError } from "@/components/redesign/app/route-error";

export default function RobotsError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppRouteError title="Robots" {...props} />;
}
