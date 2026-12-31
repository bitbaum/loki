"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { terminalHref } from "@/lib/machines/machine-href";
import { Segmented } from "@/components/ui/segmented";
import { CopyableCommand } from "@/components/control/CopyableCommand";
import { captureAdvice, type CaptureDetail, type CaptureFamily } from "@/lib/remote-capture";
import {
  formatCountdown,
  REMOTE_CONSENT_TIMEOUT_MS,
  type RemoteOutcome,
  type RemotePermission,
} from "@/lib/remote-session";

export type RemoteScreenState =
  | "waiting"
  | "connecting"
  | "waiting-host"
  | "capturing"
  | "reconnecting"
  | "no-picture"
  | "ice-failed"
  | "view"
  | "control"
  | "away"
  | RemoteOutcome;

/** What the other computer said went wrong when it could not send a picture. */
export type CaptureIssue = { detail: CaptureDetail; family?: CaptureFamily };

const consentMinutes = REMOTE_CONSENT_TIMEOUT_MS / 60_000;

// A screen that cannot be shown does not take the terminal with it: these
// results leave the computer itself reachable.
const TERMINAL_STILL_WORKS = [
  "cannot-capture",
  "no-picture",
  "connect-timeout",
  "ice-failed",
  "cannot-host",
  "needs-update",
  "locked",
];

export function captureFixes(machineName: string): { id: string; text: string }[] {
  return [
    {
      id: "linux",
      text: `On ${machineName}, unlock the desktop and make sure Loki is running. Try again, then select a screen and choose Share if asked.`,
    },
    {
      id: "mac",
      text: `macOS: on ${machineName}, open System Settings → Privacy & Security → Screen & System Audio Recording, turn on Loki Desktop, then quit and reopen Loki Desktop.`,
    },
    {
      id: "windows",
      text: `On Windows, restart Loki Desktop on ${machineName}, then choose Try again.`,
    },
  ];
}

export function hostOsId(platform: string): "linux" | "mac" | "windows" | null {
  if (/mac|darwin/i.test(platform)) return "mac";
  if (/win/i.test(platform)) return "windows";
  return /linux/i.test(platform) ? "linux" : null;
}

export function RemoteScreen({
  state,
  machineName,
  machineId,
  lastSeen,
  countdownMs,
  hostOs,
  hostNote,
  captureIssue,
  controlNote,
  onCancel,
  onStop,
  onAgain,
  onMode,
  video,
  selfView = false,
}: {
  state: RemoteScreenState;
  machineName: string;
  machineId?: string;
  lastSeen?: string | null;
  countdownMs?: number;
  hostOs?: string;
  hostNote?: string | null;
  captureIssue?: CaptureIssue | null;
  controlNote?: string | null;
  onCancel?: () => void;
  onStop?: () => void;
  onAgain?: () => void;
  onMode?: (mode: RemotePermission) => void;
  video?: ReactNode;
  selfView?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [fullError, setFullError] = useState(false);
  useEffect(() => {
    const changed = () =>
      setExpanded(Boolean(document.fullscreenElement?.classList.contains("ui-remote-screen")));
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);
  const left = formatCountdown(countdownMs ?? 0);
  if (
    state === "capturing" ||
    state === "waiting" ||
    state === "connecting" ||
    state === "waiting-host" ||
    state === "reconnecting"
  ) {
    const waiting = state === "waiting" || state === "waiting-host";
    const title =
      state === "capturing"
        ? `Starting screen sharing on ${machineName}`
        : state === "reconnecting"
          ? `Connecting to ${machineName} again`
          : state === "waiting-host"
            ? `Waiting for someone at ${machineName}`
            : waiting
              ? `Waiting for ${machineName}`
              : `Connecting to ${machineName}`;
    const body =
      state === "capturing"
        ? `Waiting for the first picture. If a sharing prompt appears on ${machineName}, choose Share there.`
        : state === "waiting-host"
          ? `If a request appears on ${machineName}, allow screen sharing there to continue.`
          : state === "reconnecting"
            ? `The picture stopped. Loki is connecting to ${machineName} again.`
            : waiting
              ? `Someone at ${machineName} needs to allow this. Nothing is shown until they do.`
              : `${machineName} is starting the live picture.`;

    return (
      <main className="ui-remote-stage ui-remote-screen mx-auto flex max-w-xl flex-col justify-center gap-4 px-5 py-8">
        {/* Keep the same player through negotiation and first paint. */}
        <div key="media" hidden>
          {video}
        </div>
        <h1 className="ui-page-title">{title}</h1>
        <p className="text-text-secondary">{body}</p>
        {state !== "reconnecting" && (
          <p className="tabular-nums text-text-secondary" role="timer">
            {waiting ? `${left} left to respond` : `${left} left to connect`}
          </p>
        )}
        <button type="button" className="ui-btn-secondary min-h-11 self-start" onClick={onCancel}>
          Cancel
        </button>
      </main>
    );
  }

  if (
    state === "timed-out" ||
    state === "declined" ||
    state === "cannot-capture" ||
    state === "connect-timeout" ||
    state === "offline" ||
    state === "cannot-host" ||
    state === "needs-update" ||
    state === "locked" ||
    state === "no-picture" ||
    state === "ice-failed" ||
    state === "ended"
  ) {
    const fixes = captureFixes(machineName);
    const first = hostOsId(hostOs ?? "");
    const fix = fixes.find((entry) => entry.id === first);
    const copy = failureCopy(
      state as RemoteOutcome | "no-picture" | "ice-failed",
      machineName,
      lastSeen,
      hostNote,
    );
    // When that computer said what went wrong, say that and the next step.
    // Otherwise the general advice for its system.
    const advice =
      state === "cannot-capture" && captureIssue
        ? captureAdvice({ machineName, ...captureIssue })
        : null;
    return (
      <main className="ui-remote-stage ui-remote-screen mx-auto flex max-w-xl flex-col justify-center gap-4 px-5 py-8">
        <h1 className="ui-page-title">{copy.title}</h1>
        <p className="text-text-secondary">{copy.body}</p>
        {state === "cannot-capture" && (
          <p className="text-text-secondary">
            {advice?.body ??
              fix?.text ??
              `Check that ${machineName} is unlocked and Loki is running, then try again.`}
          </p>
        )}
        {advice?.command && <CopyableCommand command={advice.command} />}
        <div className="flex flex-wrap gap-2">
          {state !== "ended" && (
            <button type="button" className="ui-btn-primary min-h-11" onClick={onAgain}>
              {copy.action}
            </button>
          )}
          {machineId && TERMINAL_STILL_WORKS.includes(state) && (
            <Link
              href={terminalHref(machineId)}
              className="ui-btn-secondary min-h-11"
              prefetch={false}
            >
              Open terminal on {machineName}
            </Link>
          )}
          <Link href="/compute" className="ui-btn-secondary min-h-11">
            Back to Compute
          </Link>
        </div>
      </main>
    );
  }

  const controlling = state === "control";
  const system = hostOsId(hostOs ?? "");
  const viewOnlyHost = system === "mac" || system === "windows";
  const away = state === "away";
  return (
    <main className="ui-remote-stage ui-remote-screen flex flex-col">
      <header className="flex flex-col gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate font-medium" title={machineName}>
            {machineName}
          </p>
          <p className="flex items-center gap-1 text-sm text-text-secondary">
            <span aria-hidden className="ui-dot ui-dot-positive" /> Live
          </p>
          <button
            type="button"
            className="ui-btn-secondary min-h-11 shrink-0"
            onClick={async (e) => {
              const stage = e.currentTarget.closest("main");
              try {
                setFullError(false);
                if (document.fullscreenElement) await document.exitFullscreen();
                else if (stage?.requestFullscreen) await stage.requestFullscreen();
                else setFullError(true);
              } catch {
                setFullError(true);
              }
            }}
          >
            {expanded ? "Exit full screen" : "Full screen"}
          </button>
          <button type="button" className="ui-btn-secondary min-h-11 shrink-0" onClick={onStop}>
            Stop
          </button>
        </div>
        {fullError && <p role="status">Full screen isn’t available in this window.</p>}
        {controlling && (
          <p className="text-sm text-text-secondary">You’re controlling {machineName}</p>
        )}
        <Segmented
          label="How you use this computer"
          value={controlling ? "control" : "view"}
          onChange={(id) => onMode?.(id === "control" ? "control" : "view")}
          options={[
            { id: "view", label: "View only", disabled: away },
            {
              id: "control",
              label: "Control",
              disabled: away || selfView || !onMode || viewOnlyHost,
            },
          ]}
        />
        {!onMode && !controlling && !selfView && !away && (
          <p className="text-text-secondary">A browser can share its screen for viewing only.</p>
        )}
        {controlNote && !controlling && (
          <p role="status" className="text-text-secondary">
            {controlNote}
          </p>
        )}
        {onMode && viewOnlyHost && !selfView && !controlling && (
          <p className="text-text-secondary">
            Loki Desktop supports viewing on {system === "mac" ? "macOS" : "Windows"}. Keyboard and
            mouse control is currently available on Linux only.
          </p>
        )}
        {onMode && !viewOnlyHost && !controlNote && !selfView && !away && !controlling && (
          <p className="text-text-secondary">
            Choose Control to request keyboard and mouse access. {machineName} must allow it
            separately.
          </p>
        )}
      </header>
      {selfView && (
        <p className="px-4 pb-3 text-text-secondary" role="status">
          You’re looking at this computer’s own screen; control works from another device.
        </p>
      )}
      {away && (
        <p className="px-4 pb-3 text-text-secondary" role="status">
          You’re away. Loki is working on {machineName}. Watching only; Control is off while you’re
          away.
        </p>
      )}
      <div
        key="media"
        className={`flex min-h-0 flex-1 flex-col overflow-hidden ${controlling ? "ui-remote-frame-control" : "ui-remote-frame-view"}`}
      >
        {video}
      </div>
    </main>
  );
}

function failureCopy(
  state: RemoteOutcome | "no-picture" | "ice-failed",
  machineName: string,
  lastSeen?: string | null,
  hostNote?: string | null,
): { title: string; body: string; action: string } {
  if (state === "timed-out")
    return {
      title: `${machineName} didn’t answer in time`,
      body: `The request closed after ${consentMinutes} minutes without an answer. Nothing was shared. Make sure ${machineName} is on and Loki Desktop is open there, then ask again.`,
      action: "Ask again",
    };
  if (state === "declined")
    return {
      title: `Not now on ${machineName}`,
      body: `The request was declined on ${machineName}. Nothing was shared. You can ask again when someone is at that computer.`,
      action: "Ask again",
    };
  if (state === "cannot-capture")
    return {
      title: `${machineName} couldn’t share its screen`,
      body: `Loki couldn’t get a picture from ${machineName}.`,
      action: "Try again",
    };
  if (state === "connect-timeout")
    return {
      title: `Couldn’t start the live picture from ${machineName}`,
      body: `Loki couldn’t finish connecting. Check that both devices are online and try again.`,
      action: "Try again",
    };
  if (state === "locked")
    return {
      title: `${machineName} is locked`,
      body: `${machineName} is locked or the disk is still locked, so the screen cannot be shown. Unlock it there, then try again.`,
      action: "Try again",
    };
  if (state === "ice-failed")
    return {
      title: `Couldn’t connect to ${machineName} over this network`,
      body: `Both computers need to reach each other directly, or Loki needs a relay. Nothing is being shown.`,
      action: "Try again",
    };
  if (state === "no-picture")
    return {
      title: `No picture yet from ${machineName}`,
      body: `${machineName} answered, but no picture arrived. Nothing is being shown. Try again, or check that Loki Desktop is open on that computer.`,
      action: "Try again",
    };
  if (state === "cannot-host" || state === "needs-update")
    return {
      title: `${machineName} is on, but it cannot share its screen`,
      body:
        hostNote ??
        `${machineName} is on. Its agent cannot share the screen. Update Loki Desktop on that computer, then try again.`,
      action: "Try again",
    };
  if (state === "offline")
    return {
      title: `${machineName} is offline`,
      body: lastSeen
        ? `Loki last heard from ${machineName} ${lastSeen}. Turn it on, or wake it, and make sure it’s connected to the internet. Then try again.`
        : `${machineName} is offline. Turn it on, or wake it, and make sure it’s connected to the internet. Then try again.`,
      action: "Try again",
    };
  return {
    title: "This session ended",
    body: "Nothing is being shared. You can go back to Compute and start again.",
    action: "Ask again",
  };
}
