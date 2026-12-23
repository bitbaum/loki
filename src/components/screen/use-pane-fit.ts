"use client";

import { useEffect, useRef } from "react";
import { paneResize, type PersonBrowserAction } from "@/lib/bot-browser-live-rules";

/** A pane being dragged settles first; one resize, not thirty. */
const SETTLE_MS = 250;

/**
 * Keeps the page laid out at the size of the pane it is watched in (R46): no
 * black bands, and a phone gets the page a phone gets. A resize that failed is
 * asked again only when the pane changes, so two people watching one browser
 * on different screens do not fight over its size.
 */
export function usePaneFit(
  act: (action: PersonBrowserAction) => Promise<boolean>,
  page: { key: string; width: number; height: number; sharp: boolean } | null,
) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef({ act, page });
  useEffect(() => {
    latest.current = { act, page };
  });
  const open = page?.key ?? null;
  useEffect(() => {
    const el = ref.current;
    if (!el || !open) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const fit = () => {
      const { act: send, page: now } = latest.current;
      if (!now) return;
      const size = paneResize(
        { width: el.clientWidth, height: el.clientHeight, density: window.devicePixelRatio },
        now,
      );
      if (size) void send({ do: "resize", size });
    };
    const observer = new ResizeObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(fit, SETTLE_MS);
    });
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [open]);
  return ref;
}
