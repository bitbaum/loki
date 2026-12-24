"use client";

import { useRef, type PointerEvent, type RefObject } from "react";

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
 * Spread the result on the grip (SheetGrip). The sheet follows the finger
 * without a React render per move.
 */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, onClose: () => void) {
  const start = useRef<{ y: number; at: number } | null>(null);

  const settle = () => {
    start.current = null;
    if (sheet.current) sheet.current.style.translate = "";
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      start.current = { y: event.clientY, at: event.timeStamp };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      if (!start.current || !sheet.current) return;
      sheet.current.style.translate = `0 ${Math.max(0, event.clientY - start.current.y)}px`;
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => {
      const from = start.current;
      if (!from) return;
      settle();
      if (dragCloses(event.clientY - from.y, event.timeStamp - from.at)) onClose();
    },
    onPointerCancel: settle,
  };
}
