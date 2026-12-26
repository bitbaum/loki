/**
 * The feedback tab: the one thing on the host page that opens Loki, with its
 * menu (long-press or right-click) and the remark that may appear beside it.
 *
 * One shape for everybody. A visitor and the site's owner see the same tab, in
 * the same place, at every width; the owner's also carries a dot (Loki is
 * watching, or paused) and a count of what Loki said while the panel was
 * closed. Where it sits is decided in placement.ts: the middle of the right
 * edge until the person, the page or the operator says otherwise, never by
 * measuring the page.
 *
 * It is on screen unless someone switched it off on purpose: the operator
 * pauses the token, the page renders a `data-fc-place="hidden"` region, or the
 * person hides it for themselves, undone by `Loki.show()` or `#loki`.
 */
import { CHAT_SVG, h } from "./dom";
import {
  centredTop,
  clearTop,
  fractionFor,
  nudgeTop,
  tabBand,
  TAB_WIDTH,
  topFor,
  type Side,
  type TabPosition,
} from "./placement";
import {
  createHostScanner,
  hostLauncherOnScreen,
  readAvoidRects,
  readPlaceDirective,
} from "./host-scan";
import { readPosition, writePosition } from "./visitor-placement";

export type OwnerStatus = { watching: boolean; unread: number };

export type Launcher = {
  /** Show or put away the tab: away while the panel is open, while recording,
   *  and for a person who hid it. The page's own directive still applies. */
  setShown(shown: boolean): void;
  /** Owner mode (null = a visitor). */
  setOwnerStatus(status: OwnerStatus | null): void;
  /** Show a remark beside the tab for a while; tapping it opens Loki. */
  say(text: string): void;
  /** On screen right now, ours or the page's own (`data-fc-place="host"`): the
   *  watch bar only appears when it is not. */
  isShown(): boolean;
};

/** Further than this and a press is a drag, not a tap. */
const DRAG_THRESHOLD = 6;
const LONG_PRESS_MS = 500;
/** One arrow-key press. */
const KEY_STEP = 24;
const BUBBLE_SHOWN_MS = 12_000;
/** Between the tab and what opens beside it. */
const BESIDE_GAP = 8;

export function createLauncher(opts: {
  root: ShadowRoot;
  host: HTMLElement;
  token: string;
  /** The operator's side. */
  side: Side;
  onOpen(): void;
  /** "Hide on this site": the panel owns what happens next (store it, put the
   *  tab away, say how to get it back). */
  onHide(): void;
  /** "Talk" in the menu: record without opening the panel first. */
  talk: { offered(): boolean; start(): void };
}): Launcher {
  const { root, host, token } = opts;

  // ---- the tab ----
  const fab = h("button", "fab");
  fab.type = "button";
  const icon = h("span", "fab-icon");
  icon.innerHTML = CHAT_SVG;
  const badge = h("span", "fab-badge");
  badge.style.display = "none";
  fab.append(icon, h("span", "fab-label", "Feedback"), badge);
  fab.setAttribute("aria-label", "Send feedback");
  fab.setAttribute("aria-haspopup", "dialog");
  fab.title = "Drag to move, or use the arrow keys";
  fab.addEventListener("click", (e) => {
    if (suppressClick) {
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    opts.onOpen();
  });
  root.appendChild(fab);

  function setOwnerStatus(status: OwnerStatus | null) {
    fab.classList.toggle("owner", status !== null);
    fab.classList.toggle("watching", !!status?.watching);
    const unread = status?.unread ?? 0;
    badge.textContent = unread ? (unread > 9 ? "9+" : String(unread)) : "";
    badge.style.display = unread ? "" : "none";
    // The name starts with the word on the tab, so "click Feedback" works for
    // someone who steers by voice.
    fab.setAttribute(
      "aria-label",
      status
        ? `Feedback, Loki is ${status.watching ? "watching" : "paused"}${unread ? `, ${unread} new` : ""}`
        : "Send feedback",
    );
  }

  // ---- where it is ----
  /** What the screen itself takes: its height without the browser bars that
   *  come and go while scrolling (svh, so the tab does not drift with them),
   *  its width without the scrollbar, and a phone's notch and home indicator. */
  const probe = h("div");
  probe.style.cssText =
    "position:fixed;left:0;right:0;top:0;height:100vh;height:100svh;visibility:hidden;" +
    "pointer-events:none;padding-top:env(safe-area-inset-top,0px);" +
    "padding-bottom:env(safe-area-inset-bottom,0px)";
  root.appendChild(probe);

  let position: TabPosition | null = readPosition(token);
  let shown = true;
  /** The page draws the button itself (`data-fc-place="host"`). */
  let hostDrawn = false;
  let at: { side: Side; top: number } = { side: opts.side, top: 0 };

  function screen() {
    const box = probe.getBoundingClientRect();
    const style = getComputedStyle(probe);
    const band = tabBand(box.height, {
      top: parseFloat(style.paddingTop) || 0,
      bottom: parseFloat(style.paddingBottom) || 0,
    });
    return { width: box.width, height: box.height, band };
  }

  /** What the page marked `data-fc-avoid` along one edge. */
  const avoidOn = (side: Side, width: number) =>
    readAvoidRects().filter((r) =>
      side === "left" ? r.left < TAB_WIDTH : r.right > width - TAB_WIDTH,
    );

  function draw(side: Side, top: number) {
    at = { side, top };
    fab.style.left = side === "left" ? "0" : "auto";
    fab.style.right = side === "right" ? "0" : "auto";
    fab.style.top = `${top}px`;
    fab.classList.toggle("on-left", side === "left");
  }

  function place() {
    if (drag?.moving) return;
    const directive = readPlaceDirective();
    hostDrawn = directive === "host";
    const visible = shown && !hostDrawn && directive !== "hidden";
    fab.style.display = visible ? "" : "none";
    if (!visible) {
      hideMenu();
      hideBubble();
    }
    const asked = directive === "left" || directive === "right" ? directive : null;
    const side = position?.side ?? asked ?? opts.side;
    const { width, height, band } = screen();
    const want = position ? topFor(position.y, band) : centredTop(height, band);
    draw(side, clearTop(want, band, avoidOn(side, width)));
  }

  /** The person put it here: remember it on this site. */
  function moveTo(side: Side, top: number) {
    position = { side, y: fractionFor(top, screen().band) };
    writePosition(token, position);
    hideBubble();
    place();
  }

  // ---- drag, long-press, arrow keys ----
  //
  // Pointer events cover mouse, pen and finger in one path. The tab stays on an
  // edge the whole time: it follows the pointer up and down, and changes edge
  // when the pointer crosses the middle, so what you see is where it will be.
  let drag: { id: number; x: number; y: number; grab: number; moving: boolean } | null = null;
  let pressTimer = 0;
  /** The click that ends a drag or a long-press is not a tap. */
  let suppressClick = false;
  let suppressTimer = 0;

  fab.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    suppressClick = false;
    clearTimeout(suppressTimer);
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, grab: e.clientY - at.top, moving: false };
    // A mouse has a right button for the menu.
    if (e.pointerType !== "mouse")
      pressTimer = window.setTimeout(() => {
        suppressClick = true;
        showMenu();
      }, LONG_PRESS_MS);
    try {
      fab.setPointerCapture(e.pointerId);
    } catch {
      /* a scripted event has no pointer to capture */
    }
  });
  fab.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moving) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < DRAG_THRESHOLD) return;
      drag.moving = true;
      suppressClick = true;
      clearTimeout(pressTimer);
      hideMenu();
      hideBubble();
      fab.classList.add("dragging");
    }
    const { width, band } = screen();
    draw(
      e.clientX < width / 2 ? "left" : "right",
      Math.round(Math.min(band.max, Math.max(band.min, e.clientY - drag.grab))),
    );
  });
  const endPress = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    clearTimeout(pressTimer);
    const moved = drag.moving;
    drag = null;
    // The click follows at once, or (often, after a touch) never.
    suppressTimer = window.setTimeout(() => (suppressClick = false), 400);
    if (!moved) return;
    fab.classList.remove("dragging");
    moveTo(at.side, at.top);
  };
  for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const)
    fab.addEventListener(end, endPress);

  fab.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      const { width, band } = screen();
      const direction = e.key === "ArrowUp" ? -1 : 1;
      moveTo(at.side, nudgeTop(at.top, direction, KEY_STEP, band, avoidOn(at.side, width)));
    } else if (e.key === "ArrowLeft") moveTo("left", at.top);
    else if (e.key === "ArrowRight") moveTo("right", at.top);
    else return;
    // Ours: the page must neither scroll nor take it as a shortcut.
    e.preventDefault();
    e.stopPropagation();
  });

  // ---- the menu ----
  const menu = h("div", "fabmenu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Feedback button");
  menu.style.display = "none";
  const item = (label: string, run: () => void) => {
    const button = h("button", "fabmenu-item", label);
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.addEventListener("click", () => {
      hideMenu();
      run();
    });
    menu.append(button);
    return button;
  };
  const talkItem = item("Talk", () => opts.talk.start());
  const resetItem = item("Reset position", () => {
    position = null;
    writePosition(token, null);
    place();
  });
  item("Hide on this site", () => opts.onHide());
  root.appendChild(menu);

  /** Put something on the inner side of the tab, level with it and wholly on
   *  screen. */
  function putBeside(el: HTMLElement) {
    el.style.left = el.style.right = "auto";
    el.style[at.side] = `${TAB_WIDTH + BESIDE_GAP}px`;
    el.style.display = "";
    const lowest = screen().height - el.offsetHeight - BESIDE_GAP;
    el.style.top = `${Math.max(BESIDE_GAP, Math.min(at.top, lowest))}px`;
  }

  function showMenu() {
    hideBubble();
    talkItem.style.display = opts.talk.offered() ? "" : "none";
    resetItem.style.display = position ? "" : "none";
    putBeside(menu);
    menuItems()[0]?.focus();
    document.addEventListener("pointerdown", onOutsidePress, true);
  }
  function hideMenu() {
    menu.style.display = "none";
    document.removeEventListener("pointerdown", onOutsidePress, true);
  }
  function onOutsidePress(e: Event) {
    if (!e.composedPath().includes(menu)) hideMenu();
  }
  const menuItems = () =>
    Array.from(menu.querySelectorAll<HTMLElement>(".fabmenu-item")).filter(
      (el) => el.style.display !== "none",
    );
  menu.addEventListener("keydown", (e) => {
    const items = menuItems();
    const now = items.indexOf(root.activeElement as HTMLElement);
    if (e.key === "ArrowDown") items[(now + 1) % items.length].focus();
    else if (e.key === "ArrowUp") items[(now - 1 + items.length) % items.length].focus();
    else if (e.key === "Escape" || e.key === "Tab") {
      hideMenu();
      fab.focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  // Right-click, the menu key, and a phone's own long-press.
  fab.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    showMenu();
  });

  // ---- the newest remark ----
  // A preview, never the only copy: the conversation and the count hold it. So
  // it shows over clear space or not at all.
  const bubble = h("div", "fab-bubble");
  bubble.setAttribute("role", "status");
  bubble.style.display = "none";
  const bubbleText = h("button", "fab-bubble-text");
  bubbleText.type = "button";
  bubbleText.addEventListener("click", () => opts.onOpen());
  const bubbleClose = h("button", "fab-bubble-x", "✕");
  bubbleClose.type = "button";
  bubbleClose.setAttribute("aria-label", "Dismiss");
  bubbleClose.addEventListener("click", () => hideBubble());
  bubble.append(bubbleText, bubbleClose);
  root.appendChild(bubble);
  let bubbleTimer = 0;

  function hideBubble() {
    clearTimeout(bubbleTimer);
    bubble.style.display = "none";
  }
  function say(text: string) {
    hideBubble();
    if (fab.style.display === "none" || menu.style.display !== "none" || drag?.moving) return;
    bubbleText.textContent = text;
    putBeside(bubble);
    if (createHostScanner(host).verdict(bubble.getBoundingClientRect()) !== "free") hideBubble();
    else bubbleTimer = window.setTimeout(hideBubble, BUBBLE_SHOWN_MS);
  }
  // What was clear space may not be once the page moves under it.
  document.addEventListener("scroll", hideBubble, { passive: true, capture: true });

  // ---- when it looks again ----
  // A new window size, and a change in what the page itself declares. Nothing
  // else moves it: not scrolling, not time, not a new address.
  place();
  window.addEventListener("resize", place, { passive: true });
  const declared = () => `${readPlaceDirective()} ${readAvoidRects().length}`;
  let lastDeclared = declared();
  let observeTimer = 0;
  new MutationObserver(() => {
    if (observeTimer) return;
    observeTimer = window.setTimeout(() => {
      observeTimer = 0;
      const now = declared();
      if (now === lastDeclared) return;
      lastDeclared = now;
      place();
    }, 200);
  }).observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "style", "hidden", "open", "data-fc-avoid", "data-fc-place"],
  });

  return {
    setShown(next) {
      shown = next;
      place();
    },
    setOwnerStatus,
    say,
    // A button the page draws counts: it shows the same state (Loki.status),
    // so watch mode must not add its own bar on top of it.
    isShown: () =>
      hostLauncherOnScreen() ||
      (shown && hostDrawn) ||
      (fab.isConnected && fab.style.display !== "none"),
  };
}
