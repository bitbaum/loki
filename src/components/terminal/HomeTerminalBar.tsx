"use client";

import { useState } from "react";
import Link from "next/link";
import { useStatus } from "@/hooks/use-status";
import { screenHref } from "@/lib/machines/machine-href";
import { Check, CloudOff, Copy, Loader2 } from "lucide-react";
import type { BuilderChannel } from "@/lib/event-stream-types";
import {
  TERMINAL_WAIT_ACTION_LABEL,
  terminalWaitView,
  type TerminalWaitAction,
} from "@/lib/terminal-wait";
import {
  attachSessionLabel,
  HOME_NO_MUX_LINE,
  HOME_SEALED_LINE,
  type HomeTool,
} from "@/lib/home-terminal";
import type { HomeTerminalState, useHomeFront } from "./use-home-terminal";
import { cloudIsUp } from "./use-continue-in-cloud";

const TOOL_CHOICES: ReadonlyArray<{ id: HomeTool; label: string }> = [
  { id: "claude", label: "Claude" },
  { id: "codex", label: "Codex" },
  { id: "gemini", label: "Antigravity" },
  { id: "shell", label: "Shell" },
];

/**
 * One bar above the home terminal: pick which AI tool or running Zellij
 * session to attach to on this machine (e.g. a Kitty Zellij session or
 * Antigravity when Claude runs out), plus the SSH attach command to copy.
 */
export function HomeTerminalBar({
  home,
  machineId,
  device,
  onOpenWith,
}: {
  home: HomeTerminalState & {
    openWith?: (opts: { zellijSession?: string; tool?: HomeTool }) => void;
  };
  machineId?: string | null;
  device?: { zellijSessions?: readonly string[] | null } | null;
  onOpenWith?: (opts: { zellijSession?: string; tool?: HomeTool }) => void;
}) {
  const { status, stale } = useStatus();
  const zellijSessions = device?.zellijSessions ?? [];
  const screen = !stale && status?.screens?.find((s) => s.id === machineId);
  const [copied, setCopied] = useState(false);
  if (home.state !== "open") return null;
  const openWith = onOpenWith ?? home.openWith;
  const attach = home.attach;
  const copy = async () => {
    if (!attach) return;
    try {
      await navigator.clipboard.writeText(attach);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard here: the command is on screen to select.
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      {openWith && (
        <div
          className="ui-filter-chip-row ui-scroll-fade-right"
          role="toolbar"
          aria-label="Terminal tools and sessions"
        >
          {screen && (
            <Link
              className="ui-chip-toggle"
              href={screenHref(screen.id)}
              prefetch={false}
              aria-label={`View screen on ${screen.name}`}
            >
              View screen
            </Link>
          )}
          {TOOL_CHOICES.map((t) => {
            const active = !home.zellijSession && (home.tool ?? "claude") === t.id;
            return (
              <button
                key={t.id}
                type="button"
                className={active ? "ui-chip-toggle ui-chip-toggle-active" : "ui-chip-toggle"}
                aria-pressed={active}
                onClick={() => openWith({ tool: t.id })}
              >
                {t.label}
              </button>
            );
          })}
          {!home.sealed &&
            zellijSessions.map((name) => {
              const active = home.zellijSession === name;
              return (
                <button
                  key={`zj:${name}`}
                  type="button"
                  className={active ? "ui-chip-toggle ui-chip-toggle-active" : "ui-chip-toggle"}
                  aria-pressed={active}
                  onClick={() => openWith({ zellijSession: name })}
                  title={`Attach to running terminal session "${attachSessionLabel(name)}"`}
                >
                  {attachSessionLabel(name)}
                </button>
              );
            })}
        </div>
      )}
      {!attach ? (
        <p className="ui-term-homebar" role="note">
          {home.sealed ? HOME_SEALED_LINE : HOME_NO_MUX_LINE}
        </p>
      ) : (
        <div className="ui-term-homebar" role="note">
          <span className="shrink-0 text-text-tertiary">Same screen from your computer</span>
          <code className="min-w-0 flex-1 truncate">{attach}</code>
          <button
            type="button"
            className="ui-btn-ghost min-h-11 shrink-0"
            onClick={() => void copy()}
            aria-label="Copy the command that opens this terminal from another computer"
          >
            {copied ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
    </div>
  );
}

/**
 * In place of the screen while the builder opens it, or when it could not.
 * Every wait ends (lib/terminal-wait): after a few seconds it says it is slow
 * and shows the ways on; after twenty it says who is not answering, with the
 * main way on first: the cloud when it is up, else Try again.
 */
export function HomeTerminalOpening({
  front,
  src,
}: {
  front: ReturnType<typeof useHomeFront>;
  /** The page's builder choice: which builder is waited on, and the cloud. */
  src: {
    channel: BuilderChannel;
    sources: readonly string[];
    setSource: (s: "cloud") => void;
    presence: Parameters<typeof cloudIsUp>[1];
  };
}) {
  const { channel } = src;
  const cloudOnline = cloudIsUp(src.sources, src.presence);
  const onCloud = () => src.setSource("cloud");
  const { home, skipHome } = front;
  const phase = front.phase ?? "opening";
  const error = home.state === "failed" ? home.error : undefined;
  const onRetry = home.retry;
  const onSessions = skipHome;
  const view = terminalWaitView(phase, channel, cloudOnline, error);
  const run: Record<TerminalWaitAction, () => void> = {
    retry: onRetry,
    cloud: onCloud,
    sessions: onSessions,
  };
  return (
    <div className="ui-empty-page" role={view.ended ? "alert" : "status"} aria-live="polite">
      {view.ended ? (
        <CloudOff className="h-6 w-6 text-text-tertiary" aria-hidden="true" />
      ) : (
        <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
      )}
      <p
        className={
          view.ended ? "text-base font-medium text-text-primary" : "text-sm text-text-secondary"
        }
      >
        {view.title}
      </p>
      {view.line && <p className="max-w-sm text-center text-sm text-text-secondary">{view.line}</p>}
      {view.actions.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {view.actions.map((a, i) => (
            <button
              key={a}
              type="button"
              className={
                i === 0 && view.ended ? "ui-btn-primary min-h-11" : "ui-btn-ghost min-h-11"
              }
              onClick={run[a]}
            >
              {TERMINAL_WAIT_ACTION_LABEL[a]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
