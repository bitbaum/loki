"use client";

import { useState } from "react";
import { Loader2, TerminalSquare, X } from "lucide-react";
import { postJson } from "@/lib/api/fetch";
import { attachSessionLabel } from "@/lib/home-terminal";
import type { BuilderChannel } from "@/lib/event-stream-types";
import type { ExternalSessionSummary } from "@/lib/machines/fleet-snapshot";

/**
 * Surfaces an active AI tool session running outside Loki on the current
 * machine (e.g. Gemini in Kitty+Zellij, or Claude/Codex in plain Ghostty/Alacritty).
 * - Tier 1 (Zellij detected): one click attaches live to that exact Zellij session.
 * - Tier 2 (plain terminal): one click resumes the exact conversation inside Loki's
 *   managed PTY (`resume: true`) so it gets phone access, tool switching, and offload.
 */
export function AdoptExternalBar({
  deviceName,
  channel,
  machineId,
  sessions,
  attachedZellij,
  onAttachZellij,
  onResumedInLoki,
  onFallbackLaunch,
}: {
  deviceName?: string;
  channel: BuilderChannel;
  machineId?: string | null;
  sessions?: readonly ExternalSessionSummary[];
  attachedZellij?: string | null;
  onAttachZellij?: (zellijSession: string) => void;
  onResumedInLoki?: (tab: string, commandId?: string) => void;
  onFallbackLaunch?: () => void;
}) {
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
  if (candidate.mode === "continue" && !onResumedInLoki && !onFallbackLaunch) return null;

  const where = candidate.zellijSession
    ? `in ${attachSessionLabel(candidate.zellijSession)}`
    : candidate.tmux
      ? "in tmux"
      : deviceName
        ? `on ${deviceName}`
        : "outside Loki";

  const what = `${candidate.label} · ${candidate.repo} · ${candidate.words}`;

  const continueInLoki = async () => {
    if (!onResumedInLoki) {
      onFallbackLaunch?.();
      return;
    }
    setBusy(true);
    try {
      const res = await postJson("/api/agent/launch", {
        tab: candidate.repo,
        dir: candidate.cwd,
        agent: candidate.tool,
        resume: true,
        channel,
        ...(channel === "local" && machineId ? { computer: machineId } : {}),
        ...(candidate.name ? { name: candidate.name } : {}),
      });
      if (res.ok) {
        const body = (await res.json().catch(() => ({}))) as {
          tab?: string;
          commandId?: string;
        };
        onResumedInLoki(body.tab ?? candidate.repo, body.commandId);
        return;
      }
      onFallbackLaunch?.();
    } catch {
      onFallbackLaunch?.();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ui-term-notice" role="status">
      <TerminalSquare className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate" title={`${what} ${where}`}>
        <span className="font-medium text-text-primary">{candidate.label}</span> · {candidate.repo}
        {/* The tool and the project are what fits beside the buttons on a phone. */}
        <span className="max-md:hidden"> · {candidate.words}</span>
      </span>
      <button
        type="button"
        className="ui-btn-secondary min-h-11 shrink-0"
        disabled={busy}
        aria-label={`${candidate.mode === "attach" ? "Attach to" : "Continue in Loki:"} ${what}`}
        onClick={() => {
          if (candidate.mode === "attach" && candidate.zellijSession && onAttachZellij) {
            onAttachZellij(candidate.zellijSession);
          } else {
            void continueInLoki();
          }
        }}
      >
        {busy ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        ) : candidate.mode === "attach" ? (
          "Attach"
        ) : (
          "Continue"
        )}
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
