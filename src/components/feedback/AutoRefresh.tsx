"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * The status page updates itself: re-reads the server page every `everyMs`
 * while the tab is visible, until the report reaches a final stage. No
 * polling of anything but this one page.
 */
export function AutoRefresh({ everyMs = 20_000, active }: { everyMs?: number; active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyMs);
    return () => window.clearInterval(id);
  }, [active, everyMs, router]);
  return null;
}
