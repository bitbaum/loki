/**
 * The screen of a bot's browser: watch it live, take the wheel, hand it back.
 *
 * lib/bot-browser drives (a bot's steps, one at a time, with its bounds);
 * this file is what a PERSON adds to the same session — never a second
 * browser. A watcher gets CDP `Page.startScreencast` frames (only while
 * someone watches, at most BROWSER_LIVE_FPS, newest wins), and the state the
 * picture cannot carry: who drives, what the bot last did and where, what it
 * is waiting for, a dialog's words, a native picker's options.
 *
 * A person's step takes the wheel (`control = "person"`): from then on the
 * bot is refused, looks included, until "handback". The person may type
 * anything — a password too; that is the point of taking over — and nothing
 * they type is kept or shown in the timeline.
 *
 * Every browser's whole process tree is measured (PSS from /proc) and closed
 * over its cap. The rules are lib/bot-browser-live-rules.
 */
import { readFileSync } from "node:fs";
import {
  allBotBrowsers,
  botBrowserByKey,
  botBrowserKey,
  botBrowsersOf,
  announce,
  closeSession,
  onBotBrowserChange,
  openSession,
  type Session,
} from "@/lib/bot-browser";
import { BOT_BROWSER_VIEWPORT, openableUrl } from "@/lib/bot-browser-rules";
import {
  AGENTS_BOT_ID,
  BROWSER_CLOSED_WORDS,
  BROWSER_LIVE_FPS,
  botLabel,
  browserMemCapMb,
  describePersonAction,
  plainBrowserError,
  type BrowserLiveFrame,
  type PersonBrowserAction,
} from "@/lib/bot-browser-live-rules";

type CDPSession = import("playwright").CDPSession;
type Page = import("playwright").Page;
type Watcher = (frame: BrowserLiveFrame) => void;

type Cast = {
  page: Page;
  cdp: CDPSession;
  image: string;
  pending: boolean;
  lastSentAt: number;
  timer: ReturnType<typeof setTimeout> | null;
};

const store = globalThis as unknown as {
  __lokiBrowserWatchers?: Map<string, Set<Watcher>>;
  __lokiBrowserCasts?: Map<string, Cast>;
  __lokiBrowserLiveWired?: boolean;
  __lokiBrowserMemWatch?: ReturnType<typeof setInterval> | null;
};
const watchers = (store.__lokiBrowserWatchers ??= new Map<string, Set<Watcher>>());
const casts = (store.__lokiBrowserCasts ??= new Map<string, Cast>());

function frameOf(s: Session, image: string): BrowserLiveFrame {
  return {
    state: "live",
    key: s.key,
    bot: botLabel(s.botId),
    image,
    width: BOT_BROWSER_VIEWPORT.width,
    height: BOT_BROWSER_VIEWPORT.height,
    url: s.page.url(),
    title: "",
    control: s.control,
    agentUsed: s.agentUsed,
    asking: s.asking,
    last: s.last,
    picker: s.picker,
    dialog: s.dialog,
    mb: s.mb,
  };
}

function send(key: string, frame: BrowserLiveFrame): void {
  for (const w of watchers.get(key) ?? []) w(frame);
}

/** Paint now if the rate allows, else once the window opens (newest wins). */
function paint(s: Session): void {
  const c = casts.get(s.key);
  if (!c || !c.image) return;
  const wait = c.lastSentAt + 1000 / BROWSER_LIVE_FPS - Date.now();
  if (wait <= 0) {
    c.lastSentAt = Date.now();
    send(s.key, frameOf(s, c.image));
    return;
  }
  if (c.timer) return;
  c.timer = setTimeout(() => {
    c.timer = null;
    const live = botBrowserByKey(s.key);
    if (live) paint(live);
  }, wait);
}

async function startCast(s: Session): Promise<void> {
  const existing = casts.get(s.key);
  if (existing && existing.page === s.page) return;
  if (existing) await stopCast(s.key);
  const cdp = await s.context.newCDPSession(s.page).catch(() => null);
  if (!cdp) return;
  const c: Cast = { page: s.page, cdp, image: "", pending: false, lastSentAt: 0, timer: null };
  casts.set(s.key, c);
  cdp.on("Page.screencastFrame", (e: { data: string; sessionId: number }) => {
    void cdp.send("Page.screencastFrameAck", { sessionId: e.sessionId }).catch(() => undefined);
    c.image = e.data;
    const live = botBrowserByKey(s.key);
    if (live) paint(live);
  });
  await cdp
    .send("Page.startScreencast", {
      format: "jpeg",
      quality: 55,
      maxWidth: BOT_BROWSER_VIEWPORT.width,
      maxHeight: BOT_BROWSER_VIEWPORT.height,
    })
    .catch(() => undefined);
  // The screencast sends only when the page changes: paint the page as it is.
  const still = await s.page
    .screenshot({ type: "jpeg", quality: 55, timeout: 5_000 })
    .catch(() => null);
  if (still && !c.image) {
    c.image = Buffer.from(still).toString("base64");
    paint(s);
  }
}

async function stopCast(key: string): Promise<void> {
  const c = casts.get(key);
  if (!c) return;
  casts.delete(key);
  if (c.timer) clearTimeout(c.timer);
  await c.cdp.send("Page.stopScreencast").catch(() => undefined);
  await c.cdp.detach().catch(() => undefined);
}

/** One listener for the engine's changes, wired once per process. */
function wire(): void {
  if (store.__lokiBrowserLiveWired) return;
  store.__lokiBrowserLiveWired = true;
  onBotBrowserChange((key, s, closed) => {
    if (!s) {
      void stopCast(key);
      send(key, { state: "closed", reason: closed?.reason ?? "closed", peakMb: closed?.peakMb });
      return;
    }
    if (!watchers.get(key)?.size) return;
    // A click that opened a new tab moved the session: follow it.
    if (casts.get(key)?.page !== s.page) void startCast(s);
    paint(s);
  });
}

/**
 * Watch one browser of this account (by key, or the most recently used).
 * Returns the key watched (null when none is open) and how to stop.
 */
export async function watchBotBrowser(
  userId: string,
  key: string | null,
  watcher: Watcher,
): Promise<{ key: string | null; stop: () => void }> {
  wire();
  const s = key ? botBrowserByKey(key) : (botBrowsersOf(userId)[0] ?? null);
  if (!s || s.userId !== userId) {
    watcher({ state: "closed", reason: "none" });
    return { key: null, stop: () => {} };
  }
  const set = watchers.get(s.key) ?? new Set<Watcher>();
  watchers.set(s.key, set);
  set.add(watcher);
  await startCast(s);
  const c = casts.get(s.key);
  if (c?.image) watcher(frameOf(s, c.image));
  return {
    key: s.key,
    stop: () => {
      set.delete(watcher);
      if (set.size === 0) {
        watchers.delete(s.key);
        void stopCast(s.key);
      }
    },
  };
}

async function hostResolves(host: string): Promise<boolean> {
  const { lookup } = await import("node:dns/promises");
  return lookup(host).then(
    () => true,
    () => false,
  );
}

export type PersonStepResult = { ok: true; key: string } | { ok: false; error: string };

/** Runs in the page: the <select> now focused, for the viewer's picker. */
const PICKER_READER = String.raw`(function () {
  var el = document.activeElement;
  if (!el || el.tagName !== "SELECT") return null;
  var n = Number(el.getAttribute("data-loki-n") || 0);
  if (!n) { n = 900; el.setAttribute("data-loki-n", "900"); }
  return { n: n, selected: el.value, options: Array.prototype.slice.call(el.options, 0, 100).map(function (o) { return { value: o.value, label: String(o.text).slice(0, 80) }; }) };
})()`;

/**
 * A person's step in one of their bots' browsers (or a new one of their own,
 * when they open an address with none open). Takes the wheel; "handback"
 * gives it back. One step at a time with the bot's own queue.
 */
export async function personBrowserStep(
  userId: string,
  key: string | null,
  action: PersonBrowserAction,
): Promise<PersonStepResult> {
  wire();
  let s = key ? botBrowserByKey(key) : (botBrowsersOf(userId)[0] ?? null);
  if (s && s.userId !== userId) return { ok: false, error: "That browser is not yours." };
  const fresh = !s;
  if (!s) {
    if (action.do !== "open") return { ok: false, error: "No browser is open. Open an address." };
    const opened = await openSession(botBrowserKey(userId, AGENTS_BOT_ID), {
      userId,
      botId: AGENTS_BOT_ID,
    }).catch((e: unknown) => {
      console.warn(
        `[bot-browser] open failed: ${e instanceof Error ? e.message.split("\n")[0] : e}`,
      );
      return { ok: false as const, detail: BROWSER_CLOSED_WORDS.failed };
    });
    if (!opened.ok) return { ok: false, error: opened.detail };
    s = opened.session;
  }
  const session = s;
  session.lastUsedAt = Date.now();
  const run = session.queue.then(() => personPerform(session, action));
  session.queue = run.catch(() => undefined);
  const error = await run.catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
  session.lastUsedAt = Date.now();
  // A browser opened for this address and the address did not open: close it
  // again, so the screen says why with "Try again" instead of a blank page.
  if (error && fresh && action.do === "open") await closeSession(session, "closed");
  else if (botBrowserByKey(session.key)) announce(session);
  return error ? { ok: false, error: plainBrowserError(error) } : { ok: true, key: session.key };
}

/** Returns an error sentence, or null when it worked. */
async function personPerform(s: Session, action: PersonBrowserAction): Promise<string | null> {
  const page = s.page;
  const now = Date.now();
  if (action.do === "handback") {
    if (s.control === "person") s.handedBack = { from: s.tookOverAt ?? "", to: page.url() };
    s.control = "bot";
    s.tookOverAt = null;
    s.picker = null;
    s.last = { by: "person", caption: describePersonAction(action), at: now };
    return null;
  }
  if (action.do === "close") {
    await closeSession(s, "closed");
    return null;
  }
  if (s.control !== "person") {
    s.control = "person";
    s.tookOverAt = page.url();
  }
  s.asking = null;
  s.dialog = null;
  let target: { x: number; y: number; width: number; height: number } | undefined;
  switch (action.do) {
    case "tap":
      target = { x: action.x - 12, y: action.y - 12, width: 24, height: 24 };
      await page.mouse.click(action.x, action.y);
      s.picker = await page.evaluate<Session["picker"]>(PICKER_READER).catch(() => null);
      break;
    case "type":
      await page.keyboard.insertText(action.text);
      break;
    case "press":
      await page.keyboard.press(action.key);
      break;
    case "scroll":
      await page.mouse.wheel(0, action.by === "down" ? 640 : -640);
      break;
    case "back":
      await page.goBack({ waitUntil: "domcontentloaded" }).catch(() => null);
      break;
    case "open": {
      const url = openableUrl(
        /^[a-z][a-z0-9+.-]*:/i.test(action.url) ? action.url : `https://${action.url}`,
      );
      if (!url.ok) return url.why;
      try {
        await page.goto(url.url, { waitUntil: "domcontentloaded" });
      } catch (e) {
        // The private-network guard aborts a host it cannot resolve, which
        // reads as ERR_FAILED; a name that does not exist is a typo, not a block.
        const msg = e instanceof Error ? e.message : String(e);
        if (/ERR_FAILED/.test(msg) && !(await hostResolves(new URL(url.url).hostname)))
          throw new Error("net::ERR_NAME_NOT_RESOLVED");
        throw e;
      }
      break;
    }
    case "choose":
      await page.locator(`[data-loki-n="${action.n}"]`).first().selectOption(action.value);
      s.picker = null;
      break;
    case "takeover":
      break;
  }
  s.last = {
    by: "person",
    caption: describePersonAction(action),
    at: now,
    ...(target ? { target } : {}),
  };
  return null;
}

// ── Memory ───────────────────────────────────────────────────────────────────

/** Proportional set size of these processes in MB (Linux /proc), or null. */
export function processesMb(pids: readonly number[]): number | null {
  if (process.platform !== "linux" || pids.length === 0) return null;
  let kb = 0;
  for (const pid of pids) {
    try {
      const m = /^Pss:\s+(\d+)/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, "utf8"));
      if (m) kb += Number(m[1]);
    } catch {
      /* gone, or not ours to read */
    }
  }
  return kb > 0 ? Math.round(kb / 1024) : null;
}

/** Every process of one browser, from Chromium itself. */
async function browserPids(s: Session): Promise<number[]> {
  const cdp = await s.browser.newBrowserCDPSession().catch(() => null);
  if (!cdp) return [];
  try {
    const info = (await cdp.send("SystemInfo.getProcessInfo")) as {
      processInfo: { id: number }[];
    };
    return info.processInfo.map((p) => p.id).filter((id) => id > 0);
  } catch {
    return [];
  } finally {
    await cdp.detach().catch(() => undefined);
  }
}

/** Measure every open browser; close any over the cap. */
export async function measureBotBrowsers(): Promise<void> {
  const cap = browserMemCapMb(process.env);
  for (const s of allBotBrowsers()) {
    const mb = processesMb(await browserPids(s));
    if (mb === null) continue;
    s.mb = mb;
    s.peakMb = Math.max(s.peakMb ?? 0, mb);
    if (mb > cap) {
      console.warn(`[bot-browser] ${mb} MB is over the ${cap} MB cap — closing`);
      await closeSession(s, "memory");
    }
  }
}

/** Measure every browser every 10 s while any is open. Called after every
 *  step, by a bot or a person, so no browser goes unmeasured. */
export function ensureMemoryWatch(): void {
  if (store.__lokiBrowserMemWatch) return;
  void measureBotBrowsers();
  const t = setInterval(() => {
    if (allBotBrowsers().length === 0) {
      clearInterval(t);
      store.__lokiBrowserMemWatch = null;
      return;
    }
    void measureBotBrowsers();
  }, 10_000);
  t.unref?.();
  store.__lokiBrowserMemWatch = t;
}
