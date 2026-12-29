"use client";

import { useEffect, useState } from "react";
import { ArrowUpCircle, Copy, Check, RefreshCw, X } from "lucide-react";
import { useClipboard } from "@/hooks/use-clipboard";
import { getLokiDesktop, type UpdateState } from "./types";

/**
 * "A new Loki Desktop is ready", on every page inside the app, with one button
 * (0.8.99 installs every kind itself; Ubuntu asks for the password in its own
 * window). An older one on Ubuntu still shows the command it needs, and what
 * cannot install itself gets the download. Dismissed until the next version.
 */

import { UPDATE_BANNER_DISMISS_KEY as DISMISS_KEY } from "@/config/brand-storage";

export function UpdateBanner() {
  const [state, setState] = useState<UpdateState | null>(null);
  const { copied, copy } = useClipboard();
  const [installing, setInstalling] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.sessionStorage.getItem(DISMISS_KEY);
    } catch {
      return null;
    }
  });

  useEffect(() => {
    const bridge = getLokiDesktop();
    if (
      typeof bridge?.getUpdateState !== "function" ||
      typeof bridge?.onUpdateState !== "function"
    ) {
      return;
    }
    let alive = true;
    void bridge.getUpdateState().then((s) => {
      if (alive) setState(s ?? null);
    });
    const unsubscribe = bridge.onUpdateState((s) => {
      setState(s ?? null);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  function onDismiss() {
    if (!state?.newVersion) return;
    try {
      window.sessionStorage.setItem(DISMISS_KEY, state.newVersion);
    } catch {
      /* private mode */
    }
    setDismissedVersion(state.newVersion);
  }

  function onCopy(text: string) {
    copy(text);
  }

  async function onInstall() {
    const bridge = getLokiDesktop();
    if (typeof bridge?.quitAndInstall !== "function") return;
    setInstalling(true);
    // Installed: the app closes and opens again. Still here: it did not go in.
    const done = await bridge.quitAndInstall().catch(() => false);
    if (!done) setInstalling(false);
  }

  // Nothing to show?
  if (!state || dismissedVersion === state.newVersion) return null;
  // Only show on the "downloaded" phase — at "available" we don't yet know
  // the downloaded file path or whether the update succeeded.
  if (state.phase !== "downloaded") return null;
  if (!state.newVersion) return null;

  const format = state.installFormat;
  const canInstall = state.canInstall ?? (format === "appimage" || format === "exe");
  const isDebInstall = format === "deb" && !canInstall;
  const debCommand = state.downloadedFile
    ? `sudo dpkg -i ${quoteIfNeeded(state.downloadedFile)}`
    : null;

  return (
    <div className="ui-update-banner" role="status" aria-live="polite">
      <ArrowUpCircle className="ui-update-banner-icon h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="ui-update-banner-text min-w-0 flex-1">
        <span className="font-medium">Loki Desktop v{state.newVersion} ready.</span>{" "}
        {isDebInstall && debCommand ? (
          <span className="text-text-secondary">
            Paste this into a terminal once. After that, updating is one button.
          </span>
        ) : canInstall ? (
          <span className="text-text-secondary">
            {state.error ??
              (format === "deb"
                ? "This computer asks for its password, then Loki opens again."
                : "Loki closes for a moment and opens again.")}
          </span>
        ) : (
          <span className="text-text-secondary">
            <a href="/download" className="ui-public-link">
              Download it
            </a>{" "}
            and install it over this one.
          </span>
        )}
        {isDebInstall && debCommand && <code className="ui-update-banner-cmd">{debCommand}</code>}
      </div>

      <div className="ui-update-banner-actions">
        {isDebInstall && debCommand && (
          <button
            type="button"
            onClick={() => onCopy(debCommand)}
            className="ui-btn-ghost ui-btn-xs"
            title="Copy command"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span className="ml-1">{copied ? "Copied" : "Copy"}</span>
          </button>
        )}
        {canInstall && (
          <button
            type="button"
            onClick={onInstall}
            disabled={installing}
            className="ui-btn-primary ui-btn-xs"
          >
            <RefreshCw className={installing ? "h-3.5 w-3.5 animate-spin" : "h-3.5 w-3.5"} />
            <span className="ml-1">{installing ? "Updating…" : "Update"}</span>
          </button>
        )}
        <a href="/releases" className="ui-btn-ghost ui-btn-xs" title="See what changed">
          Changelog
        </a>
        <button
          type="button"
          onClick={onDismiss}
          className="ui-btn-ghost ui-btn-xs"
          title="Dismiss (will reappear on next version)"
          aria-label="Dismiss update banner"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

/** Quote a path for the user's shell if it contains spaces. dpkg + bash
 *  split `/opt/Loki Desktop/file.deb` on whitespace without quotes.
 *  Single-quote escape is safest for paste-into-terminal. */
function quoteIfNeeded(path: string): string {
  if (!/\s/.test(path)) return path;
  return `'${path.replace(/'/g, `'\\''`)}'`;
}
