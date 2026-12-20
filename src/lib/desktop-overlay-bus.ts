"use client";

import { useEffect, useState } from "react";

const OVERLAY_EVENT = "loki:desktop-overlay-count";
let activeOverlays = 0;

/**
 * Notify Loki Desktop's native `WebContentsView` layer when a React modal,
 * Command Palette (`Cmd+K`), or floating drawer is open so native Chromium
 * views never paint over overlays.
 */
export function useRegisterDesktopOverlay(open: boolean): void {
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    activeOverlays += 1;
    window.dispatchEvent(new CustomEvent(OVERLAY_EVENT, { detail: activeOverlays }));
    return () => {
      activeOverlays = Math.max(0, activeOverlays - 1);
      window.dispatchEvent(new CustomEvent(OVERLAY_EVENT, { detail: activeOverlays }));
    };
  }, [open]);
}

/** True while any top-level React overlay (CommandPalette, AskLoki, dialog) is visible. */
export function useDesktopOverlayOpen(): boolean {
  const [count, setCount] = useState(() => activeOverlays);
  useEffect(() => {
    const handler = (e: Event) => {
      const next = (e as CustomEvent<number>).detail;
      setCount(typeof next === "number" ? next : activeOverlays);
    };
    window.addEventListener(OVERLAY_EVENT, handler);
    return () => window.removeEventListener(OVERLAY_EVENT, handler);
  }, []);
  return count > 0;
}
