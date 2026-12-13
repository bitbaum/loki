"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

/**
 * "Start a new project" for someone who is not the operator: the studio
 * builds their first site, so they go to the one place that files that —
 * /change, "Start from scratch", with their own words already in it. They
 * were shown "this is the operator's tool" here, and the landing box's
 * sentence was lost (Agata, 4 Dec 2026).
 */
export function StartSiteRedirect() {
  const brief = useSearchParams().get("brief") ?? "";
  useEffect(() => {
    const draft = JSON.stringify({ mode: "new", changes: brief.slice(0, 2000) });
    window.location.replace(`/change#brief=${encodeURIComponent(draft)}`);
  }, [brief]);
  return <p className="text-sm text-text-secondary">Opening your new site…</p>;
}
