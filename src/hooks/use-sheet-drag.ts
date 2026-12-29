"use client";

import { useRef, type PointerEvent } from "react";

/** Pulled this far, or this fast, the sheet goes; anything less, it returns. */
const CLOSE_DISTANCE_PX = 110;
const CLOSE_SPEED_PX_PER_MS = 0.6;

/** Does letting go here close the sheet? */
export function dragCloses(distance: number, ms: number): boolean {
  if (distance <= 0) return false;
  return distance >= CLOSE_DISTANCE_PX || distance / Math.max(ms, 1) >= CLOSE_SPEED_PX_PER_MS;
}

/**
 * Pull a sheet down by its grip to close it, as every phone sheet closes.
 * Spread the result on the grip (SheetGrip), which is the sheet's own first
 * child. The sheet follows the finger without a React render per move and
 * animates smoothly off-screen on dismiss (or springs back on release).
 */
export function useSheetDrag(onClose: () => void) {
  const start = useRef<{ y: number; at: number } | null>(null);

  const place = (event: PointerEvent<HTMLElement>, offset: number, animate = false) => {
    const sheet = event.currentTarget.parentElement;
    if (!sheet) return;
    sheet.style.transition = animate ? "translate 180ms cubic-bezier(0.32, 0.72, 0, 1)" : "";
    sheet.style.translate = offset > 0 ? `0 ${offset}px` : "";
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      start.current = { y: event.clientY, at: event.timeStamp };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (start.current) place(event, Math.max(0, event.clientY - start.current.y));
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const from = start.current;
      if (!from) return;
      start.current = null;
      const distance = event.clientY - from.y;
      if (dragCloses(distance, event.timeStamp - from.at)) {
        const sheet = event.currentTarget.parentElement;
        if (sheet) {
          sheet.style.transition = "translate 180ms cubic-bezier(0.32, 0.72, 0, 1)";
          sheet.style.translate = "0 100%";
          setTimeout(onClose, 175);
        } else {
          onClose();
        }
        return;
      }
      place(event, 0, true);
    },
    onPointerCancel: (event: PointerEvent<HTMLElement>) => {
      start.current = null;
      place(event, 0, true);
    },
  };
}
