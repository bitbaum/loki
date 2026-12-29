/**
 * The screen of the owner's own computer, watched and taken over from Loki.
 *
 * Why: on 2026-12-07 the owner said the reason they run agents on their
 * computer and not in the cloud is that they can watch the screen while
 * Claude clicks around, and they want that "regardless of whether it's a
 * local session on the computer or in the cloud", from the phone too. Loki
 * already shows its own browser live (Terminal → Browser, docs/architecture/
 * screen.md). This is the same picture for the computer's whole screen.
 *
 * How it flows:
 *   viewer opens /api/screen/live ─▶ first viewer queues `screen_start`
 *   Loki Desktop (desktop) ─ captures the screen ~2×/s ─▶ /api/screen/frame
 *   /api/screen/live ◀─ frames fan out to every viewer (SSE)
 *   a tap or key ─▶ /api/screen/input ─▶ `screen_input` ─▶ runner presses it
 *   last viewer leaves ─▶ `screen_stop`
 *
 * Consent lives on the computer, never on the phone: the runner captures
 * nothing until the person at the computer turns "Show this screen in Loki"
 * on (tray menu), and presses nothing unless "Let Loki take over" is on too.
 * A phone can ask; only the computer can say yes. Every refusal comes back
 * as a frame with a reason, so the viewer says what to do instead of waiting.
 *
 * Request-free and DOM-free: the routes, the web pane and the desktop runner
 * all import this file (scripts/test/computer-screen.ts).
 */

/** Captures per second while someone watches. Enough to follow a pointer. */
export const SCREEN_FPS = 2;
/** The longest side of a frame, px. A phone needs no more; it keeps frames small. */
export const SCREEN_MAX_SIDE = 1440;
/** JPEG quality, 0–100. */
export const SCREEN_JPEG_QUALITY = 60;
/** A frame's base64 may be at most this long (the route refuses longer). */
export const SCREEN_FRAME_MAX_CHARS = 1_500_000;
/** A remembered frame older than this is not shown as the screen. */
export const SCREEN_FRAME_MAX_AGE_MS = 60_000;
/** Text typed in one input, at most. */
export const SCREEN_TEXT_MAX = 500;

/** Why the runner is not sending the screen. */
export type ScreenOffReason =
  /** "Show this screen in Loki" is off on the computer. */
  | "not-shared"
  /** The computer cannot capture its screen (e.g. a Wayland session that refused). */
  | "cannot-capture"
  /** This runner has no screen (the headless cloud builder). */
  | "no-display";

export type ScreenFrame =
  | {
      state: "live";
      seq: number;
      /** JPEG, base64. */
      image: string;
      /** The frame's size, px. */
      width: number;
      height: number;
      /** The screen's real size, px, which input points are given in. */
      screenWidth: number;
      screenHeight: number;
      /** The person at the computer allowed taking over. */
      control: boolean;
      at: number;
    }
  | { state: "off"; reason: ScreenOffReason; detail?: string; at: number };

export const SCREEN_OFF_WORDS: Record<ScreenOffReason, { title: string; line: string }> = {
  "not-shared": {
    title: "Your computer's screen isn't shared",
    line: "On the computer, open Loki's menu in the tray and turn on “Show this screen in Loki”. Only the computer itself can turn it on.",
  },
  "cannot-capture": {
    title: "Your computer couldn't capture its screen",
    line: "Allow screen capture for Loki on the computer. On Linux, a Wayland session may ask each time; an X11 session does not.",
  },
  "no-display": {
    title: "This builder has no screen",
    line: "The cloud builder runs without a desktop. Watch its browser instead.",
  },
};

/** Keys a person may press on the computer from Loki: the ones a phone keyboard lacks. */
export const SCREEN_KEYS = [
  "Return",
  "Escape",
  "BackSpace",
  "Tab",
  "Up",
  "Down",
  "Left",
  "Right",
  "Page_Up",
  "Page_Down",
  "space",
] as const;
export type ScreenKey = (typeof SCREEN_KEYS)[number];

export type ScreenInput =
  /** Press at a point of the screen, in screen px. */
  | { kind: "tap"; x: number; y: number; button?: "left" | "right" }
  | { kind: "key"; key: ScreenKey }
  | { kind: "type"; text: string }
  /** Scroll at a point, in wheel notches; negative is up. */
  | { kind: "scroll"; x: number; y: number; dy: number };

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Pure: a ScreenInput from anything, or why not. Used by the route that
 * queues the input and again by the runner before it presses anything.
 */
export function parseScreenInput(
  raw: unknown,
): { ok: true; input: ScreenInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "input must be an object" };
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case "tap": {
      if (!isNum(r.x) || !isNum(r.y) || r.x < 0 || r.y < 0 || r.x > 20_000 || r.y > 20_000)
        return { ok: false, error: "tap needs x and y on the screen" };
      const button = r.button === "right" ? "right" : "left";
      return { ok: true, input: { kind: "tap", x: Math.round(r.x), y: Math.round(r.y), button } };
    }
    case "key":
      return (SCREEN_KEYS as readonly unknown[]).includes(r.key)
        ? { ok: true, input: { kind: "key", key: r.key as ScreenKey } }
        : { ok: false, error: "that key cannot be pressed from Loki" };
    case "type": {
      if (typeof r.text !== "string" || !r.text) return { ok: false, error: "type needs text" };
      const text = r.text.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "").slice(0, SCREEN_TEXT_MAX);
      return text
        ? { ok: true, input: { kind: "type", text } }
        : { ok: false, error: "type needs text" };
    }
    case "scroll": {
      if (!isNum(r.x) || !isNum(r.y) || !isNum(r.dy))
        return { ok: false, error: "scroll needs x, y, dy" };
      const dy = Math.max(-20, Math.min(20, Math.round(r.dy)));
      if (!dy) return { ok: false, error: "scroll needs dy" };
      return { ok: true, input: { kind: "scroll", x: Math.round(r.x), y: Math.round(r.y), dy } };
    }
    default:
      return { ok: false, error: "unknown input" };
  }
}

/**
 * Pure: the xdotool calls that press an input on an X11 desktop (Linux).
 * Each entry is one argv for `xdotool`, never a shell string, so typed text
 * can never become a command.
 */
export function xdotoolCalls(input: ScreenInput): string[][] {
  switch (input.kind) {
    case "tap":
      return [
        ["mousemove", "--sync", String(input.x), String(input.y)],
        ["click", input.button === "right" ? "3" : "1"],
      ];
    case "key":
      return [["key", "--clearmodifiers", input.key]];
    case "type":
      return [["type", "--clearmodifiers", "--delay", "8", "--", input.text]];
    case "scroll":
      return [
        ["mousemove", "--sync", String(input.x), String(input.y)],
        ["click", "--repeat", String(Math.abs(input.dy)), input.dy < 0 ? "4" : "5"],
      ];
  }
}

/** Linux input-event keycodes for Wayland `ydotool key` (from linux/input-event-codes.h). */
const YDOTOOL_KEYCODE: Record<ScreenKey, number> = {
  Return: 28,
  Escape: 1,
  BackSpace: 14,
  Tab: 15,
  Up: 103,
  Down: 108,
  Left: 105,
  Right: 106,
  Page_Up: 104,
  Page_Down: 109,
  space: 57,
};

/**
 * Pure: `ydotool` argv calls for Wayland desktops (e.g. Tlonix KDE Plasma 6,
 * modern Ubuntu Wayland). Each entry is an argv array, never a shell string.
 */
export function ydotoolCalls(input: ScreenInput): string[][] {
  switch (input.kind) {
    case "tap":
      return [
        ["mousemove", "--absolute", "-x", String(input.x), "-y", String(input.y)],
        ["click", input.button === "right" ? "0xC1" : "0xC0"],
      ];
    case "key": {
      const code = YDOTOOL_KEYCODE[input.key];
      return [["key", `${code}:1`, `${code}:0`]];
    }
    case "type":
      return [["type", "--key-delay", "8", "--", input.text]];
    case "scroll":
      return [
        ["mousemove", "--absolute", "-x", String(input.x), "-y", String(input.y)],
        ["mousemove", "--wheel", "-x", "0", "-y", String(-input.dy)],
      ];
  }
}

/** Pure: a point on the frame (frame px) as a point on the real screen (screen px). */
export function frameToScreen(
  point: { x: number; y: number },
  frame: { width: number; height: number; screenWidth: number; screenHeight: number },
): { x: number; y: number } {
  const sx = frame.screenWidth / Math.max(1, frame.width);
  const sy = frame.screenHeight / Math.max(1, frame.height);
  return {
    x: Math.min(frame.screenWidth - 1, Math.max(0, Math.round(point.x * sx))),
    y: Math.min(frame.screenHeight - 1, Math.max(0, Math.round(point.y * sy))),
  };
}

/** Pure: the capture size for a screen, longest side at most SCREEN_MAX_SIDE. */
export function captureSize(screen: { width: number; height: number }): {
  width: number;
  height: number;
} {
  const scale = Math.min(1, SCREEN_MAX_SIDE / Math.max(screen.width, screen.height, 1));
  return {
    width: Math.max(1, Math.round(screen.width * scale)),
    height: Math.max(1, Math.round(screen.height * scale)),
  };
}
