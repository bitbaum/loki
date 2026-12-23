"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";

export type PageContentsItem = { id: string; label: string };

/** Fewer than this and a closed "On this page" line costs more than it saves. */
const FOLD_FROM = 5;

/**
 * What is on this page. A quiet list that stays beside the text on a wide
 * screen and marks the section being read; on a phone one closed line above
 * the text, and only where the page has enough sections to need it.
 *
 * Two elements, one list: `open` on a <details> is DOM state, which no
 * breakpoint can change. Only one of them is ever displayed.
 */
export function PageContents({
  items,
  fold,
}: {
  items: readonly PageContentsItem[];
  fold: boolean;
}) {
  const [current, setCurrent] = useState(items[0]?.id ?? "");

  useEffect(() => {
    const targets = items
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => !!el);
    if (targets.length === 0 || typeof IntersectionObserver === "undefined") return;
    // The section crossing the upper part of the screen is the one being read.
    const seen = new IntersectionObserver(
      (entries) => {
        const hit = entries.find((entry) => entry.isIntersecting);
        if (hit) setCurrent(hit.target.id);
      },
      { rootMargin: "-15% 0px -75% 0px" },
    );
    for (const target of targets) seen.observe(target);
    return () => seen.disconnect();
  }, [items]);

  const list = (
    <ol className="ui-pp-toc-list">
      {items.map((item) => (
        <li key={item.id}>
          <a
            href={`#${item.id}`}
            className="ui-pp-toc-link"
            aria-current={item.id === current ? "location" : undefined}
          >
            {item.label}
          </a>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      {fold && items.length >= FOLD_FROM && (
        <details className="ui-pp-toc-fold">
          <summary className="ui-pp-toc-summary">
            On this page
            <ChevronDown className="ui-disclosure-chevron" aria-hidden />
          </summary>
          {list}
        </details>
      )}
      <nav className="ui-pp-toc" aria-label="On this page">
        {list}
      </nav>
    </>
  );
}
