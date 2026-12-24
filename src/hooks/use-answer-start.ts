"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";

/** Air between the header and the first line of the answer. */
const GAP_PX = 8;

/**
 * Keeps the START of a new answer in view, under the thread's header.
 *
 * chatkit follows the bottom, which is right while an answer fits the screen.
 * One longer than the screen then ended with its first line behind the header,
 * and the reader scrolled up to begin. So: follow until the answer's first
 * line would leave the screen, then hold it there, and let the person read
 * down at their own pace. Scrolling, and the jump button, stay theirs.
 *
 * Call it after `useStickToBottom`, so it corrects what that just did.
 */
export function useAnswerStart(
  scrollRef: RefObject<HTMLDivElement | null>,
  /** An answer is being written now. */
  writing: boolean,
  /** Changes whenever the thread's content does. */
  change: string,
  following: boolean,
) {
  /** Where the answer was held; null while nothing is. */
  const heldAt = useRef<number | null>(null);
  /** An answer was written in this view: an opened old thread is left alone. */
  const armed = useRef(false);
  const wasWriting = useRef(false);
  const followingNow = useRef(following);

  useLayoutEffect(() => {
    followingNow.current = following;
    const landed = wasWriting.current && !writing;
    if (writing && !wasWriting.current) {
      heldAt.current = null;
      armed.current = true;
    }
    wasWriting.current = writing;
    if (armed.current) holdStart(scrollRef.current, heldAt, following, landed);
  }, [scrollRef, writing, change, following]);

  // What comes under a finished answer later (its next steps) grows the thread
  // without a render here, and following it would push the first line away.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const inner = el?.firstElementChild;
    if (!el || !inner || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (armed.current) holdStart(el, heldAt, followingNow.current, false);
    });
    observer.observe(inner);
    return () => observer.disconnect();
  }, [scrollRef, change]);
}

function holdStart(
  el: HTMLDivElement | null,
  heldAt: RefObject<number | null>,
  following: boolean,
  /** The saved answer just replaced the preview. */
  landed: boolean,
) {
  if (!el) return;
  // Held already: only that swap may move it again, and only when the person
  // has not scrolled since.
  const held = heldAt.current;
  if (held !== null && (!landed || Math.abs(el.scrollTop - held) > 2)) return;
  if (held === null && !following) return;

  const turns = el.querySelectorAll<HTMLElement>(".ui-loki-turn");
  const answer = turns[turns.length - 1];
  if (!answer) return;
  const inset = parseFloat(getComputedStyle(el).scrollPaddingTop) || 0;
  const top = answer.getBoundingClientRect().top - el.getBoundingClientRect().top;
  const above = inset + GAP_PX - top;
  if (above <= 0 && held === null) return;
  // chatkit has no call for "stop following"; an upward wheel is how it learns
  // that a reader wants to stay where they are.
  el.dispatchEvent(new WheelEvent("wheel", { deltaY: -1, bubbles: true }));
  el.scrollTop -= above;
  heldAt.current = el.scrollTop;
}
