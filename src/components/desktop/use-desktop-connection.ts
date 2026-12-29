"use client";

import { useEffect, useState } from "react";
import { getLokiDesktop, type PollerState } from "./types";

/**
 * Is Loki Desktop, on the computer this page is open on, in touch with Loki?
 * Only inside Loki Desktop, which hands the page its own state; null in a
 * browser. Told as it changes, without asking on a timer.
 */
export function useDesktopConnection(): PollerState | null {
  const [state, setState] = useState<PollerState | null>(null);
  useEffect(() => {
    const bridge = getLokiDesktop();
    if (!bridge?.getPollerStatus || !bridge.onPollerStatus) return;
    let cancelled = false;
    bridge
      .getPollerStatus()
      .then((s) => {
        if (!cancelled) setState(s.state);
      })
      .catch(() => {
        /* not known: nothing is said */
      });
    const unsubscribe = bridge.onPollerStatus((next) => {
      if (!cancelled) setState(next.state);
    });
    return () => {
      cancelled = true;
      try {
        unsubscribe?.();
      } catch {
        /* listener already torn down */
      }
    };
  }, []);
  return state;
}
