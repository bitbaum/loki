"use client";

import { useEffect } from "react";
import { useTheme } from "next-themes";
import { isThemeModeValue } from "@/config/theme";

/**
 * Keeps the account's light/dark choice in step with the one this browser
 * shows. next-themes keeps the choice in localStorage on Loki's origin; the
 * widget on the owner's own site lives on another origin and cannot read it,
 * so the choice is also saved to the account (PUT /api/me/theme), where the
 * widget asks for it (widget/theme-mode.ts). Saved only when the choice
 * changes while the page is open: what a page opens with was not chosen now,
 * and opening a page changes nothing (R134 items 2 and 6). Renders nothing.
 */
let lastSavedTheme: string | null = null;

export function ThemeSync() {
  const { theme } = useTheme();
  useEffect(() => {
    if (!isThemeModeValue(theme)) return;
    if (lastSavedTheme === null) lastSavedTheme = theme;
    if (lastSavedTheme === theme) return;
    const before = lastSavedTheme;
    lastSavedTheme = theme;
    void fetch("/api/me/theme", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
    }).catch(() => {
      lastSavedTheme = before;
    });
  }, [theme]);
  return null;
}
