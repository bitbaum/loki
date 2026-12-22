"use client";

import { Lock } from "lucide-react";
import { usePrivateZone } from "@/hooks/use-private-zone";

/** "Lock now", while a PIN is set and the area is open. Draws nothing otherwise. */
export function LockPrivateButton() {
  const { configured, unlocked, lock } = usePrivateZone();
  if (!configured || !unlocked) return null;
  return (
    <button type="button" className="ui-btn-secondary min-h-11" onClick={() => void lock()}>
      <Lock className="h-4 w-4" aria-hidden="true" />
      Lock now
    </button>
  );
}
