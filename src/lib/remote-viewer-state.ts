/**
 * What the person watching sees. A blank track is not a picture.
 * Raw host reasons stay in this module; the screen only gets these states.
 */

export const REMOTE_VIEWER_STATES = [
  "connecting",
  "waiting",
  "waiting-host",
  "capturing",
  "reconnecting",
  "no-picture",
  "ice-failed",
  "view",
  "control",
  "away",
  "timed-out",
  "declined",
  "cannot-capture",
  "connect-timeout",
  "offline",
  "locked",
  "ended",
  "cannot-host",
  "needs-update",
] as const;

export type RemoteViewerState = (typeof REMOTE_VIEWER_STATES)[number];

export type RemoteViewerEvent =
  | { type: "start" }
  | { type: "host-waiting" }
  | { type: "allowed" }
  | { type: "frame" }
  | { type: "control" }
  | { type: "away" }
  | { type: "drop" }
  | { type: "fail"; reason: string }
  | { type: "consent-timeout" }
  | { type: "connect-timeout" };

const FAIL: Record<string, RemoteViewerState> = {
  "timed-out": "timed-out",
  declined: "declined",
  "not-shared": "declined",
  "cannot-capture": "cannot-capture",
  offline: "offline",
  "cannot-host": "cannot-host",
  "needs-update": "needs-update",
  locked: "locked",
  "connect-timeout": "connect-timeout",
  "ice-failed": "ice-failed",
};

/** Next viewer state. A frame is the only event that may show the picture. */
export function nextViewerState(
  current: RemoteViewerState,
  event: RemoteViewerEvent,
): RemoteViewerState {
  if (event.type === "start") return "connecting";
  if (event.type === "host-waiting")
    return current === "view" || current === "control" ? current : "waiting-host";
  if (event.type === "allowed") {
    if (current === "view" || current === "control" || current === "away") return current;
    return "connecting";
  }
  if (event.type === "frame")
    return current === "control" ? "control" : current === "away" ? "away" : "view";
  if (event.type === "control")
    return current === "view" || current === "control" ? "control" : current;
  if (event.type === "away") return "away";
  if (event.type === "drop") {
    if (current === "ended" || current === "declined" || current === "timed-out") return current;
    return "reconnecting";
  }
  if (event.type === "consent-timeout")
    return current === "view" || current === "control" ? current : "timed-out";
  if (event.type === "connect-timeout")
    return current === "view" || current === "control" ? current : "no-picture";
  if (event.type === "fail") return FAIL[event.reason] ?? "cannot-capture";
  return current;
}

/** Backoff before reconnect attempt n (1-based), in milliseconds. */
export function reconnectDelayMs(attempt: number): number {
  const step = Math.max(1, attempt);
  return Math.min(8_000, 500 * 2 ** (step - 1));
}

export function pictureIsLive(videoWidth: number, videoHeight: number): boolean {
  return videoWidth > 0 && videoHeight > 0;
}
