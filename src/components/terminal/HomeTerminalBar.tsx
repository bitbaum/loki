"use client";

import { useState } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { HOME_NO_MUX_LINE, HOME_SEALED_LINE } from "@/lib/home-terminal";
import type { HomeTerminalState } from "./use-home-terminal";

/**
 * One line above the home terminal: the command that opens this same screen
 * from another computer, to copy. Where the machine has no multiplexer, or
 * the terminal runs sealed, it says so instead of showing a command that
 * would not work.
 */
export function HomeTerminalBar({ home }: { home: HomeTerminalState }) {
  const [copied, setCopied] = useState(false);
  if (home.state !== "open") return null;
  if (!home.attach) {
    return (
      <p className="ui-term-homebar" role="note">
        {home.sealed ? HOME_SEALED_LINE : HOME_NO_MUX_LINE}
      </p>
    );
  }
  const attach = home.attach;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(attach);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard here: the command is on screen to select.
    }
  };
  return (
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
  );
}

/** In place of the screen while the builder opens it, or when it could not. */
export function HomeTerminalOpening({
  home,
  onRetry,
}: {
  home: HomeTerminalState;
  onRetry: () => void;
}) {
  if (home.state === "failed") {
    return (
      <div className="ui-empty-page">
        {/* Calm, and the one next step under it: it read as a red error,
            flush left above a centred button (walk, 6 Dec 2026). */}
        <p className="max-w-sm text-center text-sm text-text-secondary" role="status">
          {home.error}
        </p>
        <button type="button" className="ui-btn-primary min-h-11" onClick={onRetry}>
          Open the terminal
        </button>
      </div>
    );
  }
  return (
    <div className="ui-empty-page" role="status">
      <Loader2 className="ui-spinner h-5 w-5" aria-hidden="true" />
      <p className="text-sm text-text-secondary">Opening the terminal…</p>
    </div>
  );
}
