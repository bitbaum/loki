"use client";

import { useEffect } from "react";
import { getLokiDesktop, type LokiDesktopBridge } from "./types";

/**
 * When the Loki web app is rendered inside Loki Desktop (web-shell mode),
 * the user shouldn't have to copy/paste an agent token from Settings — the app
 * already knows who they are (NextAuth cookie is the same), and the local
 * runtime already has IPC for storing a token.
 *
 * This effect closes that loop silently:
 *   1. Detect `window.lokiDesktop` (with legacy alias fallback, only present inside Electron).
 *   2. Ask the main process if a token is already saved — bail if yes.
 *   3. POST /api/agent-tokens with browser-session auth (cookies travel
 *      with the request because we're on the same origin as the API).
 *   4. Persist the returned ck_… string via `lokiDesktop.saveToken`,
 *      which auto-restarts the main-process poller and the next web
 *      dispatch lands in a terminal Loki Desktop owns with no further setup.
 *
 * Failures degrade gracefully — the user can still mint a token by hand
 * from Settings → Agent tokens, which is the path used when the app is
 * open in a normal browser.
 */
import { AUTO_MINT_SESSION_FLAG as SESSION_FLAG } from "@/config/brand-storage";

function hasAutoMintBridge(
  b: Partial<LokiDesktopBridge> | undefined,
): b is Pick<LokiDesktopBridge, "loadToken" | "saveToken" | "getMachineIdentity" | "saveMachineKey"> {
  return typeof b?.loadToken === "function" && typeof b?.saveToken === "function";
}

export function FleetRunnerAutoMint() {
  useEffect(() => {
    let cancelled = false;

    async function maybeMint() {
      const bridge = getLokiDesktop();
      if (!hasAutoMintBridge(bridge)) return;

      // Within a single tab/window, run at most once per session — the auto-
      // mint endpoint is cheap, but a hot-reload loop or fast nav storm
      // shouldn't spawn duplicate "Loki Desktop (auto)" tokens.
      try {
        if (window.sessionStorage.getItem(SESSION_FLAG) === "1") return;
        window.sessionStorage.setItem(SESSION_FLAG, "1");
      } catch {
        /* private mode etc — non-fatal */
      }

      try {
        const existing = await bridge.loadToken();
        if (existing) return;
      } catch {
        // If we can't even read the token file, the IPC layer is broken —
        // bailing here is the only safe move.
        return;
      }

      try {
        const identity =
          typeof bridge.getMachineIdentity === "function"
            ? await bridge.getMachineIdentity()
            : null;
        const res = await fetch("/api/agent-tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({
            label: "Loki Desktop (auto)",
            ...(identity?.machineId ? { machineId: identity.machineId } : {}),
          }),
        });
        if (!res.ok) {
          // 401 → user is not yet signed in (mount fired during the sign-in
          // page render). The next navigation re-runs this effect.
          return;
        }
        const body = (await res.json()) as {
          token?: string;
          machineId?: string;
          machineKey?: string;
        };
        if (cancelled || !body.token) return;
        await bridge.saveToken(body.token);
        if (body.machineId && body.machineKey && typeof bridge.saveMachineKey === "function")
          await bridge.saveMachineKey(body.machineId, body.machineKey);
        console.info("[loki-desktop] auto-mint complete; main-process poller restarted");
      } catch (err) {
        console.warn("[loki-desktop] auto-mint failed:", (err as Error).message);
      }
    }

    void maybeMint();
    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
