"use client";

import { AppRouteError } from "@/components/redesign/app/route-error";

export default function ErrorPage(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return <AppRouteError title="Studio requests" {...props} />;
}
