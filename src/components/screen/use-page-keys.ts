"use client";

import { useCallback, useEffect, useRef } from "react";
import { BOT_BROWSER_KEYS } from "@/lib/bot-browser-rules";
import { SCROLL_MAX_PX, type PersonBrowserAction } from "@/lib/bot-browser-live-rules";

const SPECIAL = new Set<string>(BOT_BROWSER_KEYS);
/** Letters typed this close together go to the page as one "type". */
const BATCH_MS = 120;
/** Less than this is a trembling finger, not a scroll. */
const SCROLL_MIN_PX = 4;

/**
 * Your keyboard goes to the page while you drive (G, 8 Dec 2026: "I can't type
 * into the page, only the box below" — "use it like any other browser").
 *
 * The page's picture takes focus; letters and paste become "type" (batched,
 * in order), Enter/Tab/Backspace/arrows/… become "press", the wheel and a finger scroll.
 * Every action still goes through /api/browser/input, the one door.
 */
export function usePageKeys(
  act: (action: PersonBrowserAction) => Promise<boolean>,
  youDrive: boolean,
) {
  const ref = useRef<HTMLDivElement>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const pending = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Page pixels still to scroll. One scroll is on its way at a time and the
  // next carries everything since, so the page keeps up with a finger.
  const toScroll = useRef(0);
  const scrolling = useRef(false);
  const finger = useRef<number | null>(null);

  // In order, one after another: "hello" then Enter must not arrive as Enter, "hello".
  const send = useCallback(
    (action: PersonBrowserAction) => {
      chain.current = chain.current.then(() => act(action)).catch(() => false);
    },
    [act],
  );
  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const text = pending.current;
    pending.current = "";
    if (text) send({ do: "type", text });
  }, [send]);

  // Taking over puts the keyboard on the page at once.
  useEffect(() => {
    if (youDrive) ref.current?.focus({ preventScroll: true });
  }, [youDrive]);
  useEffect(() => () => flush(), [flush]);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!youDrive || e.metaKey || e.ctrlKey || e.altKey) return; // shortcuts stay the browser's
      if (e.key.length === 1) {
        e.preventDefault();
        pending.current += e.key;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(flush, BATCH_MS);
      } else if (SPECIAL.has(e.key)) {
        e.preventDefault();
        flush();
        send({ do: "press", key: e.key as (typeof BOT_BROWSER_KEYS)[number] });
      }
    },
    [youDrive, flush, send],
  );

  const onPaste = useCallback(
    (e: React.ClipboardEvent) => {
      if (!youDrive) return;
      const text = e.clipboardData.getData("text/plain").slice(0, 2000);
      if (!text) return;
      e.preventDefault();
      flush();
      send({ do: "type", text });
    },
    [youDrive, flush, send],
  );

  const scrollBy = useCallback(
    async (dy: number) => {
      toScroll.current += dy;
      if (scrolling.current) return;
      scrolling.current = true;
      while (Math.abs(toScroll.current) >= SCROLL_MIN_PX) {
        const px = Math.min(SCROLL_MAX_PX, Math.round(Math.abs(toScroll.current)));
        const by = toScroll.current > 0 ? "down" : "up";
        toScroll.current = 0;
        if (!(await act({ do: "scroll", by, px }).catch(() => false))) break;
      }
      scrolling.current = false;
    },
    [act],
  );

  const onWheel = useCallback(
    (e: React.WheelEvent) => {
      if (youDrive) void scrollBy(e.deltaY);
    },
    [youDrive, scrollBy],
  );

  // A finger drags the page, as on any phone page.
  const onTouchStart = useCallback((e: React.TouchEvent) => {
    finger.current = e.touches.length === 1 ? e.touches[0]!.clientY : null;
  }, []);
  const onTouchMove = useCallback(
    (e: React.TouchEvent) => {
      const y = e.touches[0]?.clientY;
      if (!youDrive || finger.current === null || y === undefined) return;
      const dy = finger.current - y;
      finger.current = y;
      void scrollBy(dy);
    },
    [youDrive, scrollBy],
  );

  return { ref, onKeyDown, onPaste, onWheel, onTouchStart, onTouchMove };
}
