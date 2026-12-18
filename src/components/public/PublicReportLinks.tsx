"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { openFeedback } from "@/lib/open-feedback";

/**
 * "Report a problem" in the public header's sheet and footer is sitekit's
 * plain link to Support, marked `data-loki-report`. One listener on the page
 * opens the report sheet from it where the page has the sheet, and follows
 * the link where it does not, so it works without script too.
 */
export function PublicReportLinks() {
  const router = useRouter();
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[data-loki-report]");
      if (!(link instanceof HTMLAnchorElement)) return;
      event.preventDefault();
      const href = link.getAttribute("href") ?? "/support";
      openFeedback(() => router.push(href));
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [router]);
  return null;
}
