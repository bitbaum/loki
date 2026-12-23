"use client";

import { LockPrivateButton } from "@/components/shared/LockPrivateButton";

/**
 * The private-area line from the 10 Dec sheets: this page is only yours, and
 * Lock now is there when a PIN is set. Look follows the current shell.
 */
export function PrivateAreaNote() {
  return (
    <div className="ui-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <p className="min-w-0 text-sm text-text-secondary">
        Private area · only you can see this. It locks again when you close Loki.
      </p>
      <LockPrivateButton />
    </div>
  );
}
