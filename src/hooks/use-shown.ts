"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Is this element on a tab that is open? A panel stays mounted behind a
 * closed tab; what it reads can wait until it is looked at. Scrolled out of
 * view still counts as shown.
 */
export function useShown<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!ref.current) return;
    const seen = new IntersectionObserver(
      (entries) => setShown(entries.at(-1)?.isIntersecting ?? false),
      { rootMargin: "100000px" },
    );
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return [ref, shown] as const;
}
