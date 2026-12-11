"use client";

import { useEffect } from "react";

/**
 * Registers the service worker when the app loads (redesign PRD 2.6, R6).
 *
 * It was registered only by the notifications switch (use-push-subscription),
 * so a phone that never turned notifications on had no worker: nothing to
 * answer a page load with when the network is gone, and a browser that does
 * not offer "install" as readily. Registering is idempotent; the same file
 * and scope are used there.
 */
export function RegisterServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // No worker is not an error a person can act on: the app works without it.
      });
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });
    return () => window.removeEventListener("load", register);
  }, []);
  return null;
}
