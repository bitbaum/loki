"use client";

import { useState } from "react";
import { X } from "lucide-react";
import { deskWindowId, useDesk } from "@/hooks/use-desk";
import { useLocalNow } from "@/hooks/use-local-now";
import { continueOffer, type DeskShowing } from "@/lib/desk/rules";

/**
 * "Loki: fix the login is open on your laptop", with Continue beside it: the
 * session another device opened last, one tap from here (R25).
 */
export function ContinueHere({ onOpen }: { onOpen: (showing: DeskShowing) => void }) {
  const { devices } = useDesk();
  const now = useLocalNow();
  const [refused, setRefused] = useState<string | null>(null);
  const offer = now ? continueOffer(devices, deskWindowId(), now.getTime()) : null;
  if (!offer) return null;
  const { showing, device } = offer;
  const id = `${device.id}:${showing.source}:${showing.tab}`;
  if (id === refused) return null;
  return (
    <div className="ui-term-notice" role="status">
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium text-text-primary">{showing.title ?? "A session"}</span> is
        open on {device.name}
      </span>
      <button
        type="button"
        className="ui-btn-secondary min-h-11 shrink-0"
        onClick={() => onOpen(showing)}
      >
        Continue here
      </button>
      <button
        type="button"
        className="ui-btn-icon min-h-11 min-w-11 shrink-0"
        onClick={() => setRefused(id)}
        aria-label="Not now"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
