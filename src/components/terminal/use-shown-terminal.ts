import { useEffect, useRef, type RefObject } from "react";

type Live = "connecting" | "live" | "stalled";

/**
 * A terminal stays attached while Chat or the browser covers it (R41). Only
 * the shown one says whether the session is live, and it takes the keyboard
 * back when it is shown again.
 */
export function useShownTerminal({
  shown,
  liveState,
  onLive,
  termRef,
  takesKeys,
}: {
  shown: boolean;
  liveState: Live;
  onLive?: (state: Live) => void;
  termRef: RefObject<{ focus: () => void } | null>;
  takesKeys: boolean;
}) {
  const latest = useRef({ onLive, takesKeys });
  useEffect(() => {
    latest.current = { onLive, takesKeys };
  });
  useEffect(() => {
    if (shown) latest.current.onLive?.(liveState);
  }, [liveState, shown]);
  const wasShown = useRef(shown);
  useEffect(() => {
    if (shown && !wasShown.current && latest.current.takesKeys) termRef.current?.focus();
    wasShown.current = shown;
  }, [shown, termRef]);
}
