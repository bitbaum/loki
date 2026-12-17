"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

/**
 * "Start a new project" for someone who is not the operator: Loki writes
 * their first site while they watch, at /sites/new, with their own words
 * already in it. They were shown "this is the operator's tool" here, and the
 * landing box's sentence was lost (Agata, 4 Dec 2026); until December 2026
 * this went to /change, where a first site waited for the operator.
 */
export function StartSiteRedirect() {
  const brief = useSearchParams().get("brief") ?? "";
  useEffect(() => {
    const words = brief.trim().slice(0, 3000);
    window.location.replace(
      words ? `/sites/new?${new URLSearchParams({ words }).toString()}` : "/sites/new",
    );
  }, [brief]);
  return <p className="text-sm text-text-secondary">Opening your new site…</p>;
}
