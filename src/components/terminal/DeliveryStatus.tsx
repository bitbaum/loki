"use client";

import { X } from "lucide-react";
import { deliveryWords } from "@/lib/message-delivery";
import type { useMessageDelivery } from "./use-message-delivery";

/** Sent, delivered, picked up, or not, above the box it was sent from (R43). */
export function DeliveryStatus({
  delivery,
  agentLabel,
  refused = null,
  onSendAgain,
}: {
  delivery: ReturnType<typeof useMessageDelivery>;
  agentLabel: string;
  /** The machine said why it did not arrive; that outranks what the screen shows. */
  refused?: string | null;
  onSendAgain: (words: string) => void;
}) {
  const { message, state, clear } = delivery;
  if (!message) return null;
  const lost = refused !== null || state === "not-delivered" || state === "unconfirmed";
  return (
    <div className="ui-session-status" role="status">
      <span
        className={
          lost
            ? "ui-dot ui-dot-warning"
            : state === "sent"
              ? "ui-dot ui-dot-neutral"
              : "ui-dot ui-dot-positive"
        }
      />
      <span className="min-w-0 flex-1">
        {refused !== null
          ? `Not delivered: ${refused.replace(/\.$/, "")}.`
          : deliveryWords(state, message.busy, agentLabel)}
      </span>
      {lost && (
        <button
          type="button"
          className="ui-btn-ghost ui-tap shrink-0"
          onClick={() => onSendAgain(message.text)}
        >
          Send again
        </button>
      )}
      <button
        type="button"
        onClick={clear}
        aria-label="Dismiss"
        className="ui-icon-action shrink-0"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}
