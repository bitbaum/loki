"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { APP_NAME } from "@/config/brand";

// Build identity baked in at compile time (see next.config.ts). SHA is the
// precise "which build is this"; the version beside it is the published one,
// read on the server (lib/desktop-latest), the same as /download shows.
const SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev";

/**
 * Version stamp shown under the sidebar logo. Clicking it opens the changelog
 * (/releases).
 *
 * Why it's runtime-aware: the desktop app (Loki Desktop) just wraps the web UI
 * and tags its User-Agent with `FleetRunner/<ver>`. So:
 *   - In the browser → "build <sha>" (this web deployment).
 *   - In Loki Desktop → "Loki Desktop <ver> · <sha>" — the desktop app version
 *     AND the web build it's currently showing.
 * That makes the web-vs-desktop difference explicit: when the desktop loads a
 * deployed build that lags your local server, the two SHAs simply differ.
 */
/** Read Loki Desktop version from the User-Agent — client-only, with a
 *  null server snapshot so SSR/hydration match (no setState-in-effect). */
const noopSubscribe = () => () => {};
function clientDesktopVersion(): string | null {
  const m = navigator.userAgent.match(/(?:LokiDesktop|FleetRunner)\/([\d.]+)/i);
  return m ? m[1] : null;
}

export function BrandVersion({ latest }: { latest: string }) {
  const desktopVersion = useSyncExternalStore(noopSubscribe, clientDesktopVersion, () => null);

  const label = desktopVersion ? `Loki Desktop v${desktopVersion}` : `v${latest}`;
  const tooltip = desktopVersion
    ? `Loki Desktop v${desktopVersion} (desktop) · web v${latest} · build ${SHA}: view changelog`
    : `${APP_NAME} v${latest} · build ${SHA}: view changelog`;

  return (
    <Link
      href="/releases"
      title={tooltip}
      className="ui-tap mt-1.5 flex w-full truncate text-micro text-text-muted transition-colors hover:text-text-secondary"
    >
      {label}
    </Link>
  );
}
