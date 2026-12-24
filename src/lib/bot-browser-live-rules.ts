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
import { BOT_BROWSER_KEYS, type BotBrowserAction } from "./bot-browser-rules";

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

/** The pane a page is laid out for: the watcher's own, within these bounds
 *  (R46). Below, a page is unusable; above, a picture is slow to send. */
export const PANE_MIN = { width: 320, height: 240 } as const;
export const PANE_MAX = { width: 2560, height: 1600 } as const;

/** The most one scroll moves a page. */
export const SCROLL_MAX_PX = 3000;

const PaneSize = z
  .object({
    width: z.number().int().min(PANE_MIN.width).max(PANE_MAX.width),
    height: z.number().int().min(PANE_MIN.height).max(PANE_MAX.height),
    /** The screen shows more than one pixel per point: send a sharp picture. */
    sharp: z.boolean(),
  })
  .strict();
export type PaneSize = z.infer<typeof PaneSize>;

/** The size to lay the page out at for a pane, or null when it already fits.
 *  A few pixels either way (a scrollbar, a rounding) are not a resize. */
export function paneResize(
  pane: { width: number; height: number; density: number },
  page: { width: number; height: number; sharp: boolean },
): PaneSize | null {
  if (pane.width < 1 || pane.height < 1) return null;
  const fit = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)));
  const next = {
    width: fit(pane.width, PANE_MIN.width, PANE_MAX.width),
    height: fit(pane.height, PANE_MIN.height, PANE_MAX.height),
    sharp: pane.density > 1,
  };
  const same =
    Math.abs(next.width - page.width) <= 4 &&
    Math.abs(next.height - page.height) <= 4 &&
    next.sharp === page.sharp;
  return same ? null : next;
}

/** One thing a person watching does. Coordinates are page pixels of the
 *  bot's viewport; `n` is an element's number from the bot's last look. */
export const PersonBrowserAction = z.discriminatedUnion("do", [
  z
    .object({
      do: z.literal("tap"),
      x: z.number().min(0).max(PANE_MAX.width),
      y: z.number().min(0).max(PANE_MAX.height),
    })
    .strict(),
  z.object({ do: z.literal("type"), text: z.string().min(1).max(2000) }).strict(),
  z.object({ do: z.literal("press"), key: z.enum(BOT_BROWSER_KEYS) }).strict(),
  z
    .object({
      do: z.literal("scroll"),
      by: z.enum(["down", "up"]),
      /** How far, for a finger or a wheel; absent: most of a screen. */
      px: z.number().int().min(1).max(SCROLL_MAX_PX).optional(),
    })
    .strict(),
  z.object({ do: z.literal("back") }).strict(),
  z.object({ do: z.literal("forward") }).strict(),
  z.object({ do: z.literal("reload") }).strict(),
  // Lays the page out for the pane it is watched in. Takes no wheel: looking
  // at the agent's browser never stops the agent.
  z.object({ do: z.literal("resize"), size: PaneSize }).strict(),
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

export type BrowserClosedReason =
  "none" | "idle" | "memory" | "closed" | "busy" | "failed" | "private" | "unavailable";

/**
 * One plain sentence per state, said where the page would be. G, 6 Dec 2026,
 * on the empty screen: "ok, so no way to use browser". The old lines told a
 * first-time user to "open an address, or ask an agent to" and pointed at an
 * agent box "below" that sits to the left on a wide screen; nothing on the
 * screen looked like the way in.
 */
export const BROWSER_CLOSED_WORDS: Record<BrowserClosedReason, string> = {
  none: "Type an address above and press Open. The page opens here, and you can tap and type on it.",
  idle: "The browser closed itself after three minutes with nobody using it.",
  memory: "The browser closed: the page used more memory than one browser gets.",
  closed: "The browser is closed.",
  busy: "Every browser on this Loki is in use right now.",
  failed: "The browser could not start on this Loki.",
  private: "The browser runs on Loki's cloud, which this account cannot use yet.",
  unavailable: "No browser is installed on this Loki, so pages cannot open here.",
};

/** The one thing to press in a state with no page, or null when typing is the way in. */
export function browserNextStep(
  reason: BrowserClosedReason,
): { label: string; kind: "retry" | "ask-access" | "reopen" } | null {
  switch (reason) {
    case "none":
      return null;
    case "private":
      return { label: "Ask for access", kind: "ask-access" };
    case "idle":
    case "memory":
    case "closed":
      return { label: "Open it again", kind: "reopen" };
    case "busy":
    case "failed":
    case "unavailable":
      return { label: "Try again", kind: "retry" };
  }
}

/**
 * What the screen says before any browser is open: that one can be (null), or
 * why not — said up front, not after the person typed an address.
 */
export function browserUnavailableFrame(input: {
  allowed: boolean;
  installed?: boolean;
}): Extract<BrowserLiveFrame, { state: "closed" }> | null {
  if (!input.allowed) return { state: "closed", reason: "private" };
  if (input.installed === false) return { state: "closed", reason: "unavailable" };
  return null;
}

/**
 * A browser's error as one sentence a person can act on. Playwright's own
 * words ("page.goto: net::ERR_NAME_NOT_RESOLVED at https://…\nCall log: …")
 * reached the screen as they were.
 */
export function plainBrowserError(message: string): string {
  const m = message.split("\n")[0];
  if (/ERR_NAME_NOT_RESOLVED|ERR_NAME_RESOLUTION_FAILED/.test(m))
    return "That address was not found. Check the spelling and try again.";
  if (
    /ERR_CONNECTION_(REFUSED|RESET|CLOSED|FAILED)|ERR_ADDRESS_UNREACHABLE|ERR_EMPTY_RESPONSE/.test(
      m,
    )
  )
    return "That site did not answer. Try again in a moment.";
  if (/ERR_TIMED_OUT|Timeout \d+ms exceeded/.test(m)) return "That page took too long to open.";
  if (/ERR_CERT_|ERR_SSL_/.test(m))
    return "That site's security certificate is not valid, so it was not opened.";
  if (/ERR_FAILED|ERR_BLOCKED_BY_CLIENT|ERR_ACCESS_DENIED/.test(m))
    return "That address cannot be opened from here.";
  if (/has been closed|browser has disconnected|Target closed/.test(m))
    return "The browser closed. Open the address again.";
  return m
    .replace(/^[a-zA-Z]+\.[a-zA-Z]+: /, "")
    .replace(/ at https?:\/\/\S+$/, "")
    .slice(0, 160);
}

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
      /** The page's own size, in its pixels: what a tap is measured in. */
      width: number;
      height: number;
      /** Its still pictures come at two pixels per point. */
      sharp: boolean;
      url: string;
      title: string;
      control: BrowserControl;
      /** An agent has acted in this browser. A browser the person opened and
       *  only they used has no agent to pause or hand back to. */
      agentUsed: boolean;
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
    case "forward":
      return "Went forward";
    case "reload":
      return "Loaded the page again";
    case "resize":
      return "Fitted the page to the pane";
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
