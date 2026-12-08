"use client";

import { useEffect, useRef, useState } from "react";

const HOLD_MS = 450;

/**
 * Copy · Listen · Share under an answer, on a touch screen: shown after a
 * long press on the answer, hidden again by a press anywhere else. (With a
 * mouse they show on hover — CSS.) Under every answer at once they were
 * clutter between the messages (owner, 6 Dec 2026).
 *
 * Spread the returned props on the turn; `data-actions="on"` is the CSS hook.
 */
export function useLongPressReveal() {
  const [on, setOn] = useState(false);
  const timer = useRef<number | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => {
    if (!on) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOn(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [on]);
  useEffect(() => cancel, []);
  return {
    ref: root,
    "data-actions": on ? "on" : undefined,
    onPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType !== "touch") return;
      cancel();
      timer.current = window.setTimeout(() => setOn(true), HOLD_MS);
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerMove: (e: React.PointerEvent) => {
      if (e.pointerType === "touch" && (Math.abs(e.movementX) > 4 || Math.abs(e.movementY) > 4))
        cancel();
    },
    // The system's own long-press menu (select, copy) stays: the row appears
    // beside it rather than replacing it.
    onContextMenu: () => setOn(true),
  };
}
