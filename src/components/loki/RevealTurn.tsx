"use client";

import { useLongPressReveal } from "@/hooks/use-long-press-reveal";

/** An answer's turn whose action row shows on hover, focus or a long press. */
export function RevealTurn({ children }: { children: React.ReactNode }) {
  const reveal = useLongPressReveal();
  return (
    <div className="ui-loki-turn group/turn" {...reveal}>
      {children}
    </div>
  );
}
