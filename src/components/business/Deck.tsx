"use client";

import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import type { ResolvedDeck } from "@/lib/business/deck";
import { NOT_RECORDED } from "@/lib/business/deck";
import { cn } from "@/lib/utils";

/**
 * A presentation, shown one slide at a time (redesign PRD 9.2 point 5,
 * sheets `n-share-deck-*`). No app chrome; one primary action, Next; a way
 * to reach the founder; every number with its source. Reusable: it is given
 * a deck, the line that says whose view this is, and the product's name.
 *
 * Nothing moves by itself. Left and right arrows turn the slide.
 */
export function Deck({
  deck,
  product,
  notice,
  contactHref,
}: {
  deck: ResolvedDeck;
  product: string;
  /** "Private, for Anna Keller. Please don't forward." or the owner's preview line. */
  notice: string;
  contactHref?: string;
}) {
  const [at, setAt] = useState(0);
  const last = deck.slides.length - 1;
  const slide = deck.slides[at]!;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === "ArrowRight") setAt((i) => Math.min(last, i + 1));
      if (e.key === "ArrowLeft") setAt((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [last]);

  return (
    <div className="ui-deck">
      <header className="ui-deck-head">
        <span className="ui-deck-product">{product}</span>
        <span className="ui-deck-count" aria-live="polite">
          {at + 1} of {deck.slides.length}
        </span>
      </header>
      <p className="ui-deck-notice">
        <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{notice} Every number in this deck names its source.</span>
      </p>

      <section
        className={cn("ui-deck-slide", slide.cover && "ui-deck-slide-cover")}
        aria-roledescription="slide"
        aria-label={`${at + 1} of ${deck.slides.length}: ${slide.title}`}
      >
        {slide.kicker && <p className="ui-deck-kicker">{slide.kicker}</p>}
        <h1 className="ui-deck-title">{slide.title}</h1>
        {slide.body?.map((p) => (
          <p key={p} className="ui-deck-body">
            {p}
          </p>
        ))}
        {slide.bullets && slide.bullets.length > 0 && (
          <ul className="ui-deck-bullets">
            {slide.bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        )}
        {slide.figures.length > 0 && (
          <dl className="ui-deck-figures">
            {slide.figures.map((f) => (
              <div key={f.label} className="ui-deck-figure">
                <dt>{f.label}</dt>
                <dd className={cn(f.value === null && "ui-deck-figure-none")}>
                  {f.value ?? NOT_RECORDED}
                </dd>
                <dd className="ui-deck-source">
                  {f.href ? (
                    <a href={f.href} className="underline underline-offset-2">
                      {f.source}
                    </a>
                  ) : (
                    f.source
                  )}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <div className="ui-deck-actions">
          {at < last ? (
            <button type="button" className="ui-btn-primary min-h-11" onClick={() => setAt(at + 1)}>
              Next
            </button>
          ) : (
            <button type="button" className="ui-btn-secondary min-h-11" onClick={() => setAt(0)}>
              Back to the start
            </button>
          )}
          {at > 0 && (
            <button type="button" className="ui-btn-ghost min-h-11" onClick={() => setAt(at - 1)}>
              Back
            </button>
          )}
          {contactHref && (
            <a href={contactHref} className="ui-btn-secondary min-h-11">
              Contact the founder
            </a>
          )}
        </div>
      </section>

      <ol className="ui-deck-dots" aria-label="Slides">
        {deck.slides.map((s, i) => (
          <li key={s.title}>
            <button
              type="button"
              className={cn("ui-deck-dot", i === at && "ui-deck-dot-on")}
              aria-label={`Slide ${i + 1}: ${s.title}`}
              aria-current={i === at ? "true" : undefined}
              onClick={() => setAt(i)}
            />
          </li>
        ))}
      </ol>
    </div>
  );
}
