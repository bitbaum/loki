/**
 * The live half of a bot's browser, as pure rules: what a person watching it
 * may do, who is driving, and what one live frame carries. The browser is
 * lib/bot-browser (+ bot-browser-live); its bounds are lib/bot-browser-rules.
 *
 * Grok Bot shows its browser while it works and lets you take over; Cat Bot
 * and Loki's agents drove the same browser blind to the owner. This is the
 * screen: the owner watches any of their bots' browsers live (CDP
 * screencast) and takes the wheel with one tap. While the person drives, the
 * bot is refused — every step, a look included — until they hand back; its
 * first look after that says where the page was left. Learned from OpenAI's
 * agent and Manus (the model stops seeing the screen during a takeover);
 * docs/architecture/screen.md has the sources.
 *
 * No DOM and no browser: the server, the viewer and the tests import it.
 */
import { z } from "zod";
import { BOT_BROWSER_KEYS, BOT_BROWSER_VIEWPORT, type BotBrowserAction } from "./bot-browser-rules";

/** The bot id a person's own agents (Terminal sessions, an agent token) use
 *  when they name none. OrangeCat's bots use their own ids. */
export const AGENTS_BOT_ID = "loki";

/** Who has the wheel. */
export type BrowserControl = "bot" | "person";

/** At most this many pictures a second leave the server per watcher. */
export const BROWSER_LIVE_FPS = 6;

/** The whole browser (every process) may use this much; over it, the session
 *  is closed and the watcher told why. `LOKI_BOT_BROWSER_MEM_MB` overrides. */
export const BROWSER_MEM_CAP_MB = 700;

export function browserMemCapMb(env: Record<string, string | undefined>): number {
  const n = Number.parseInt((env.LOKI_BOT_BROWSER_MEM_MB ?? "").trim(), 10);
  return Number.isFinite(n) && n >= 200 && n <= 4000 ? n : BROWSER_MEM_CAP_MB;
}

/** What a bot is told while the person drives. */
export const TAKEN_OVER =
  "The owner has taken over this browser. Wait until they hand it back, then look again.";

/** One thing a person watching does. Coordinates are page pixels of the
 *  bot's viewport; `n` is an element's number from the bot's last look. */
export const PersonBrowserAction = z.discriminatedUnion("do", [
  z
    .object({
      do: z.literal("tap"),
      x: z.number().min(0).max(BOT_BROWSER_VIEWPORT.width),
      y: z.number().min(0).max(BOT_BROWSER_VIEWPORT.height),
    })
    .strict(),
  z.object({ do: z.literal("type"), text: z.string().min(1).max(2000) }).strict(),
  z.object({ do: z.literal("press"), key: z.enum(BOT_BROWSER_KEYS) }).strict(),
  z.object({ do: z.literal("scroll"), by: z.enum(["down", "up"]) }).strict(),
  z.object({ do: z.literal("back") }).strict(),
  z.object({ do: z.literal("open"), url: z.string().trim().min(1).max(2000) }).strict(),
  z
    .object({
      do: z.literal("choose"),
      n: z.number().int().min(0).max(500),
      value: z.string().max(500),
    })
    .strict(),
  z.object({ do: z.literal("takeover") }).strict(),
  z.object({ do: z.literal("handback") }).strict(),
  z.object({ do: z.literal("close") }).strict(),
]);
export type PersonBrowserAction = z.infer<typeof PersonBrowserAction>;

/** A box on the page, in page pixels — RobotBrowser's target. */
export type BrowserTarget = { x: number; y: number; width: number; height: number };

/** The last thing done, for the pointer, the ring and the timeline. */
export type BrowserLastAction = {
  by: BrowserControl;
  caption: string;
  target?: BrowserTarget;
  at: number;
};

/** A native <select> the person opened: a screencast cannot draw the list. */
export type BrowserPicker = {
  n: number;
  selected: string;
  options: { value: string; label: string }[];
};

export type BrowserClosedReason = "none" | "idle" | "memory" | "closed" | "busy" | "failed";

export const BROWSER_CLOSED_WORDS: Record<BrowserClosedReason, string> = {
  none: "No browser is open. Open an address, or ask an agent to.",
  idle: "Closed itself after three minutes with nobody using it.",
  memory: "Closed: it went over its memory limit.",
  closed: "Closed.",
  busy: "Every browser on this Loki is in use right now. Try again in a minute.",
  failed: "The browser could not start here.",
};

/** One frame of the screen, as the viewer gets it. */
export type BrowserLiveFrame =
  | {
      state: "live";
      /** The session's key: what input is sent to. */
      key: string;
      /** Whose browser, in words ("Your agents", "OrangeCat bot"). */
      bot: string;
      /** JPEG, base64. */
      image: string;
      width: number;
      height: number;
      url: string;
      title: string;
      control: BrowserControl;
      /** The bot stopped and is waiting for the person: why. */
      asking: string | null;
      last: BrowserLastAction | null;
      picker: BrowserPicker | null;
      /** What a page dialog said (the picture cannot show it). */
      dialog: string | null;
      mb: number | null;
    }
  | { state: "closed"; reason: BrowserClosedReason; peakMb?: number | null };

export function botLabel(botId: string): string {
  return botId === AGENTS_BOT_ID ? "Your agents" : "OrangeCat bot";
}

const host = (url: string) =>
  url
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "")
    .slice(0, 60);

/** A short line for the timeline: what was done, never what was typed. */
export function describeBotAction(a: BotBrowserAction): string {
  switch (a.do) {
    case "open":
      return `Opened ${host(a.url)}`;
    case "click":
      return a.label ? `Clicked "${a.label.slice(0, 40)}"` : "Clicked";
    case "type":
      return a.submit ? "Typed and sent" : "Typed";
    case "press":
      return `Pressed ${a.key}`;
    case "scroll":
      return a.by === "down" ? "Scrolled down" : "Scrolled up";
    case "back":
      return "Went back";
    case "look":
      return "Looked at the page";
    case "close":
      return "Closed the browser";
  }
}

export function describePersonAction(a: PersonBrowserAction): string {
  switch (a.do) {
    case "tap":
      return "Tapped";
    case "type":
      return "Typed";
    case "press":
      return `Pressed ${a.key}`;
    case "scroll":
      return a.by === "down" ? "Scrolled down" : "Scrolled up";
    case "back":
      return "Went back";
    case "open":
      return `Opened ${host(a.url)}`;
    case "choose":
      return "Chose an option";
    case "takeover":
      return "Took over";
    case "handback":
      return "Handed back";
    case "close":
      return "Closed the browser";
  }
}

/** Where a tap on the drawn picture lands on the page. */
export function tapOnPicture(
  clickX: number,
  clickY: number,
  drawn: { width: number; height: number },
  page: { width: number; height: number },
): { x: number; y: number } | null {
  if (drawn.width <= 0 || drawn.height <= 0) return null;
  const x = Math.round((clickX / drawn.width) * page.width);
  const y = Math.round((clickY / drawn.height) * page.height);
  if (x < 0 || y < 0 || x > page.width || y > page.height) return null;
  return { x, y };
}
