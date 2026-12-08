"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { deleteJson } from "@/lib/api/fetch";
import { PRIVATE_NAV_ITEMS } from "@/config/navigation";
import { isCurrentPath } from "@/lib/navigation";
import { UnlockForm } from "@/components/private/UnlockForm";
import { PRIVATE_ZONE_CLOSED_MESSAGE, type PrivateZoneBlock } from "@/lib/private-zone-block";

type PinStatus = {
  configured: boolean;
  unlocked: boolean;
  /** Never opens here: an agent-token session or the demo (lib/private-zone-block.ts). */
  closed?: PrivateZoneBlock;
};

/**
 * The PIN gate in front of a private page. It renders the same form /unlock
 * does (UnlockForm), named for the page it guards: "Memory is private", not
 * "This section is PIN-protected". A forgotten PIN still has its way out on
 * the form itself (there is no reset flow, and the form says so).
 */
export function PrivatePinGate({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname() ?? "/";
  const [status, setStatus] = useState<PinStatus | null>(null);

  useEffect(() => {
    fetch("/api/auth/pin")
      // 401 here is a session that is not a person's own (an agent token):
      // closed, never "no PIN, so open".
      .then((r) => (r.ok ? r.json() : { configured: false, unlocked: false, closed: "token" }))
      .then((d: PinStatus) => setStatus(d))
      .catch(() => setStatus({ configured: true, unlocked: false }));
  }, []);

  if (!status) {
    return (
      <div className="app-page app-page-compact" aria-busy="true" aria-label="Loading">
        <div className="mx-auto h-56 w-full max-w-xl animate-pulse rounded-xl bg-surface-raised" />
      </div>
    );
  }

  if (status.closed) {
    return (
      <div className="app-page app-page-compact">
        <div className="mx-auto w-full max-w-xl ui-settings-section">
          <p className="text-sm text-text-secondary">
            {PRIVATE_ZONE_CLOSED_MESSAGE[status.closed]}
          </p>
        </div>
      </div>
    );
  }

  if (!status.configured || status.unlocked) {
    return <>{children}</>;
  }

  const page = PRIVATE_NAV_ITEMS.find((item) => isCurrentPath(pathname, item.href));
  return (
    <div className="app-page app-page-compact">
      <div className="mx-auto w-full max-w-xl">
        <UnlockForm
          next={pathname}
          heading={page ? `${page.label} is private` : "This page is private"}
          lede="Enter your PIN to open it. It stays open for 30 minutes."
        />
      </div>
    </div>
  );
}

/** Call from sidebar lock button — clears httpOnly cookie and refreshes RSC tree. */
export async function lockPrivateZone(router: { refresh: () => void }) {
  await deleteJson("/api/auth/pin");
  router.refresh();
}
