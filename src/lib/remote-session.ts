/**
 * Live view and control of one machine, generic per machine so a later
 * rented or Tlonix computer uses the same session, auth and transport.
 *
 * Transport: WebRTC (DTLS-SRTP for the picture, SCTP over DTLS for input).
 * Loki only carries signalling. Media is end-to-end between the machine
 * and the viewer; a TURN relay, when configured, still cannot read it.
 *
 * Consent stays on the machine: Loki Desktop captures nothing until the
 * person there said yes, and presses nothing until they allowed control.
 * A browser share is view-only and lasts only while that tab stays open.
 *
 * Permission levels for later sharing: `view` and `control`. Today only
 * the owner of the machine may open a session.
 */
import {
  asCaptureDetail,
  asCaptureFamily,
  type CaptureDetail,
  type CaptureFamily,
} from "@/lib/remote-capture";

export const REMOTE_PERMISSIONS = ["view", "control"] as const;
export type RemotePermission = (typeof REMOTE_PERMISSIONS)[number];

export const REMOTE_HOST_KINDS = ["desktop", "browser"] as const;
export type RemoteHostKind = (typeof REMOTE_HOST_KINDS)[number];

/** A session with no heartbeat for this long is ended. */
export const REMOTE_IDLE_MS = 45_000;
/** A session never lives longer than this, even while it is beating. */
export const REMOTE_TTL_MS = 2 * 60 * 60_000;
/** How long the computer has to answer. One constant for the card and the viewer. */
export const REMOTE_CONSENT_TIMEOUT_MS = 120_000;
/** A remote_start older than this is stale and must not start capture. */
export const REMOTE_START_MAX_AGE_MS = REMOTE_CONSENT_TIMEOUT_MS;

/**
 * Whether a request to show a screen came too late to act on. The person who
 * asked has stopped waiting by then, so a computer that only now hears of it
 * must not ask anybody or show anything. One rule for the server and for the
 * computer, measured on the server's clock both times.
 */
export function remoteStartStale(ageMs: number, hostReady = false): boolean {
  return ageMs > REMOTE_START_MAX_AGE_MS && !hostReady;
}
/** After Allow, how long the live picture has to start. */
export const REMOTE_CONNECT_TIMEOUT_MS = 30_000;
/** Loki Desktop that can host a live session. Older agents show Update. */
export const REMOTE_DESKTOP_MIN_VERSION = "0.8.109";

export type RemoteSession = {
  id: string;
  ownerUserId: string;
  /** The machine's own id, or `browser` for a tab sharing its screen. */
  machineId: string;
  hostKind: RemoteHostKind;
  permission: RemotePermission;
  createdAt: number;
  lastBeatAt: number;
  /** Last time the desktop host itself checked in. Does not keep a viewer-less session alive. */
  lastHostBeatAt: number;
  hostReady: boolean;
  stopped: boolean;
  /** The agent token that first hosted this desktop session. */
  hostTokenId: string | null;
  /** The computer the viewer is on, when the viewer is Loki Desktop. */
  viewerMachineId: string | null;
  /** Browser the viewer used, from the request that opened the session. */
  viewerBrowser: string | null;
};

export type RemoteSignal =
  | { type: "offer"; sdp: string }
  | { type: "answer"; sdp: string }
  | {
      type: "ice";
      candidate: { candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null };
    }
  | { type: "hangup" }
  | {
      type: "host-ready";
      permission: RemotePermission;
      control: boolean;
      screenWidth?: number;
      screenHeight?: number;
    }
  | {
      type: "need-consent";
      reason:
        | "not-shared"
        | "view-only"
        | "cannot-capture"
        | "needs-update"
        | "timed-out"
        | "declined"
        | "offline"
        | "locked"
        | "waiting-host";
      /** With cannot-capture: what went wrong there, in fixed words. */
      detail?: CaptureDetail;
      /** With cannot-capture: whose package names apply on that computer. */
      family?: CaptureFamily;
    }
  | { type: "allowed"; permission: RemotePermission };

export type RemoteActor = {
  userId: string | null;
  /** A ck_* token or a session opened with one is never a person watching. */
  person: boolean;
};

/** Pure: only the machine's owner, signed in as a person, may view or control. */
export function canOpenRemoteSession(
  actor: RemoteActor,
  machineOwnerUserId: string,
): { ok: true } | { ok: false; status: 401 | 403; error: string } {
  if (!actor.userId) return { ok: false, status: 401, error: "Sign in to watch this computer." };
  if (!actor.person)
    return {
      ok: false,
      status: 403,
      error: "Only you, signed in, can watch or control this computer.",
    };
  if (actor.userId !== machineOwnerUserId)
    return { ok: false, status: 403, error: "That computer is not on this account." };
  return { ok: true };
}

export function canUseRemoteSession(
  actor: RemoteActor,
  session: RemoteSession,
): { ok: true } | { ok: false; status: 401 | 403 | 410; error: string } {
  const open = canOpenRemoteSession(actor, session.ownerUserId);
  if (!open.ok) return open;
  if (session.stopped) return { ok: false, status: 410, error: "This session has ended." };
  return { ok: true };
}

export function remoteSessionExpired(session: RemoteSession, now = Date.now()): boolean {
  if (session.stopped) return true;
  if (now - session.createdAt > REMOTE_TTL_MS) return true;
  if (now - session.lastBeatAt > REMOTE_IDLE_MS) return true;
  return false;
}

export function signalAllowedForRole(role: "host" | "viewer", type: RemoteSignal["type"]): boolean {
  if (role === "host")
    return (
      type === "offer" ||
      type === "ice" ||
      type === "hangup" ||
      type === "host-ready" ||
      type === "need-consent" ||
      type === "allowed"
    );
  return type === "answer" || type === "ice" || type === "hangup";
}

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export type RemoteInput =
  | { kind: "move"; x: number; y: number }
  | { kind: "down"; x: number; y: number; button: "left" | "right" | "middle" }
  | { kind: "up"; x: number; y: number; button: "left" | "right" | "middle" }
  | { kind: "tap"; x: number; y: number; button?: "left" | "right" }
  | { kind: "scroll"; x: number; y: number; dy: number; dx?: number }
  | { kind: "key"; key: string; down: boolean }
  | { kind: "type"; text: string }
  | { kind: "clipboard"; text: string };

const KEY_OK =
  /^(?:[A-Za-z0-9]|[.`~\-=[\]\\;',./!@#$%^&*()_+{}|:"<>?]|Enter|Escape|Backspace|Tab| |ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Home|End|PageUp|PageDown|Delete|Shift|Control|Alt|Meta|CapsLock|F(?:[1-9]|1[0-2]))$/;

function buttonOf(v: unknown): "left" | "right" | "middle" {
  return v === "right" || v === "middle" ? v : "left";
}

function point(r: Record<string, unknown>): { x: number; y: number } | null {
  if (!isNum(r.x) || !isNum(r.y) || r.x < 0 || r.y < 0 || r.x > 20_000 || r.y > 20_000) return null;
  return { x: Math.round(r.x), y: Math.round(r.y) };
}

/** Pure: one input event from the viewer, or why not. */
export function parseRemoteInput(
  raw: unknown,
): { ok: true; input: RemoteInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "input must be an object" };
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case "move": {
      const p = point(r);
      return p
        ? { ok: true, input: { kind: "move", ...p } }
        : { ok: false, error: "move needs a point" };
    }
    case "down":
    case "up": {
      const p = point(r);
      return p
        ? { ok: true, input: { kind: r.kind, ...p, button: buttonOf(r.button) } }
        : { ok: false, error: "button needs a point" };
    }
    case "tap": {
      const p = point(r);
      return p
        ? {
            ok: true,
            input: { kind: "tap", ...p, button: r.button === "right" ? "right" : "left" },
          }
        : { ok: false, error: "tap needs a point" };
    }
    case "scroll": {
      const p = point(r);
      if (!p || !isNum(r.dy)) return { ok: false, error: "scroll needs a point and dy" };
      const dy = Math.max(-20, Math.min(20, Math.round(r.dy)));
      const dx = isNum(r.dx) ? Math.max(-20, Math.min(20, Math.round(r.dx))) : 0;
      if (!dy && !dx) return { ok: false, error: "scroll needs dy" };
      return { ok: true, input: { kind: "scroll", ...p, dy, dx } };
    }
    case "key": {
      if (typeof r.key !== "string" || !KEY_OK.test(r.key))
        return { ok: false, error: "that key cannot be pressed from Loki" };
      return { ok: true, input: { kind: "key", key: r.key, down: r.down !== false } };
    }
    case "type": {
      if (typeof r.text !== "string" || !r.text) return { ok: false, error: "type needs text" };
      const text = r.text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, 500);
      return text
        ? { ok: true, input: { kind: "type", text } }
        : { ok: false, error: "type needs text" };
    }
    case "clipboard": {
      if (typeof r.text !== "string") return { ok: false, error: "clipboard needs text" };
      return { ok: true, input: { kind: "clipboard", text: r.text.slice(0, 20_000) } };
    }
    default:
      return { ok: false, error: "unknown input" };
  }
}

export function parseRemoteSignal(
  raw: unknown,
): { ok: true; signal: RemoteSignal } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "signal must be an object" };
  const r = raw as Record<string, unknown>;
  if (r.type === "offer" || r.type === "answer") {
    if (typeof r.sdp !== "string" || r.sdp.length < 8 || r.sdp.length > 80_000)
      return { ok: false, error: "sdp missing" };
    return { ok: true, signal: { type: r.type, sdp: r.sdp } };
  }
  if (r.type === "ice") {
    const c = r.candidate;
    if (!c || typeof c !== "object") return { ok: false, error: "candidate missing" };
    const cand = c as Record<string, unknown>;
    if (typeof cand.candidate !== "string" || cand.candidate.length > 2_000)
      return { ok: false, error: "candidate missing" };
    return {
      ok: true,
      signal: {
        type: "ice",
        candidate: {
          candidate: cand.candidate,
          sdpMid: typeof cand.sdpMid === "string" ? cand.sdpMid : null,
          sdpMLineIndex: typeof cand.sdpMLineIndex === "number" ? cand.sdpMLineIndex : null,
        },
      },
    };
  }
  if (r.type === "hangup") return { ok: true, signal: { type: "hangup" } };
  if (r.type === "host-ready") {
    const permission = r.permission === "control" ? "control" : "view";
    const screenWidth =
      typeof r.screenWidth === "number" && r.screenWidth > 0
        ? Math.round(r.screenWidth)
        : undefined;
    const screenHeight =
      typeof r.screenHeight === "number" && r.screenHeight > 0
        ? Math.round(r.screenHeight)
        : undefined;
    return {
      ok: true,
      signal: {
        type: "host-ready",
        permission,
        control: r.control === true,
        screenWidth,
        screenHeight,
      },
    };
  }
  if (r.type === "need-consent") {
    const reason =
      r.reason === "view-only" ||
      r.reason === "cannot-capture" ||
      r.reason === "needs-update" ||
      r.reason === "timed-out" ||
      r.reason === "declined" ||
      r.reason === "offline" ||
      r.reason === "locked" ||
      r.reason === "waiting-host"
        ? r.reason
        : "not-shared";
    // Fixed words only: a host never puts its own text in front of the viewer.
    const detail = reason === "cannot-capture" ? asCaptureDetail(r.detail) : undefined;
    const family = detail ? asCaptureFamily(r.family) : undefined;
    return {
      ok: true,
      signal: {
        type: "need-consent",
        reason,
        ...(detail ? { detail } : {}),
        ...(family ? { family } : {}),
      },
    };
  }
  if (r.type === "allowed") {
    return {
      ok: true,
      signal: { type: "allowed", permission: r.permission === "control" ? "control" : "view" },
    };
  }
  return { ok: false, error: "unknown signal" };
}

/** m:ss for a countdown. The UI reads the timeout constants, never a bare number. */
export function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export type RemoteOutcome =
  | "timed-out"
  | "declined"
  | "cannot-capture"
  | "connect-timeout"
  | "offline"
  | "locked"
  | "ended"
  | "cannot-host"
  | "needs-update";

/** The screen a viewer shows for a host result. */
export function outcomeFromReason(reason: string): RemoteOutcome | null {
  if (reason === "timed-out") return "timed-out";
  if (reason === "declined" || reason === "not-shared") return "declined";
  if (reason === "cannot-capture") return "cannot-capture";
  if (reason === "offline") return "offline";
  if (reason === "locked") return "locked";
  return null;
}

/** STUN for a direct path; TURN only when the operator set one. Never logged. */
export function iceServersFromEnv(env: NodeJS.ProcessEnv = process.env): {
  urls: string;
  username?: string;
  credential?: string;
}[] {
  const servers: { urls: string; username?: string; credential?: string }[] = [
    { urls: "stun:stun.l.google.com:19302" },
  ];
  const turn = env.LOKI_TURN_URL?.trim();
  if (turn) {
    servers.push({
      urls: turn,
      ...(env.LOKI_TURN_USER ? { username: env.LOKI_TURN_USER } : {}),
      ...(env.LOKI_TURN_PASS ? { credential: env.LOKI_TURN_PASS } : {}),
    });
  }
  return servers;
}

export const REMOTE_COPY = {
  tabMustStayOpen:
    "This tab must stay open. Closing it stops sharing. Full control of the keyboard and mouse needs Loki Desktop on that computer.",
  viewOnlyBrowser: "Watching only. The browser can share the picture; it cannot move the mouse.",
  needDesktop: "To use this computer as if you were sitting at it, install Loki Desktop there.",
  updateDesktop: "Update Loki Desktop on that computer to watch or control it live.",
  needsUpdate: "Update Loki Desktop",
  waitingHost: "Waiting for that computer",
  connecting: "Connecting",
  liveView: "Live · watching",
  liveControl: "Live · you can use this computer",
  consent:
    "On that computer, turn on “Show this screen in Loki” in Loki Desktop’s tray. Only that computer can say yes.",
  controlOff:
    "Watching is on. Keyboard and mouse need a yes on that computer for this session. On macOS and Windows, control is not supported yet.",
  noDirectPath:
    "This phone or network could not open a direct path to that computer. Try the same Wi‑Fi, or watch from a computer on that network. Loki does not run a paid relay.",
} as const;
