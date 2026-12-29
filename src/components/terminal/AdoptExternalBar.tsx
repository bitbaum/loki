"use client";

import { useState } from "react";
import { TerminalSquare, X } from "lucide-react";
import type { ExternalSessionSummary } from "@/lib/machines/fleet-snapshot";

/**
 * Surfaces an active AI tool session running outside Loki on the current
 * machine (e.g. Antigravity in Kitty+Zellij, or Claude in plain Ghostty/Alacritty).
 * - Tier 1 (Zellij detected): one click attaches live to that exact Zellij session.
 * - Tier 2 (plain terminal): one click opens Loki's session launcher so the user
 *   can continue in Loki with phone access, tool switching, and offload.
 */
export function AdoptExternalBar({
  deviceName,
  sessions,
  attachedZellij,
  onAttachZellij,
  onContinueInLoki,
}: {
  deviceName?: string;
  sessions?: readonly ExternalSessionSummary[];
  attachedZellij?: string | null;
  onAttachZellij?: (zellijSession: string) => void;
  onContinueInLoki?: () => void;
}) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (!sessions?.length) return null;
  // Prefer Tier 1 live-attachable Zellij sessions first, skipping one already attached.
  const candidate =
    sessions.find(
      (s) =>
        s.mode === "attach" &&
        s.zellijSession &&
        s.zellijSession !== attachedZellij &&
        s.id !== dismissed,
    ) ?? sessions.find((s) => s.id !== dismissed);
  if (!candidate) return null;
  if (candidate.mode === "attach" && (!candidate.zellijSession || !onAttachZellij)) return null;
  if (candidate.mode === "continue" && !onContinueInLoki) return null;

  const where = candidate.zellijSession
    ? `in Zellij (${candidate.zellijSession})`
    : candidate.tmux
      ? "in tmux"
      : deviceName
        ? `on ${deviceName}`
        : "outside Loki";

  return (
    <div className="ui-term-notice" role="status">
      <TerminalSquare className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-medium text-text-primary">{candidate.label}</span> is running on{" "}
        <span className="font-medium text-text-primary">{candidate.repo}</span> {where}
      </span>
      <button
        type="button"
        className="ui-btn-secondary min-h-11 shrink-0"
        onClick={() => {
          if (candidate.mode === "attach" && candidate.zellijSession && onAttachZellij) {
            onAttachZellij(candidate.zellijSession);
          } else {
            onContinueInLoki?.();
          }
        }}
      >
        {candidate.mode === "attach" ? "Attach here" : "Continue in Loki"}
      </button>
      <button
        type="button"
        className="ui-btn-icon min-h-11 min-w-11 shrink-0"
        onClick={() => setDismissed(candidate.id)}
        aria-label="Dismiss"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
