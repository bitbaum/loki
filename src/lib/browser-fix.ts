/**
 * "Fix this" from the browser panel (G, 8 Dec 2026: browse normally while Loki
 * watches, notice what is broken, and have the agent in the Terminal fix it
 * right there — then see the fix on the same page). The message the session's
 * agent receives: the page, what is wrong in the person's words, and what to
 * do. Shipping still goes through the usual approval.
 */
export const FIX_WHAT_MAX = 1000;

/** The session beside the browser: its name, and how to type a message into it. */
export type FixTarget = { session: string; send: (message: string) => Promise<void> };

export function fixRequest(url: string, what: string): string {
  const said = what.trim().slice(0, FIX_WHAT_MAX);
  return [
    `On ${url} — ${said}`,
    "",
    "Please fix this in this project. Open that page in your browser to see it.",
    "When the fix is live, tell me, so I can check the same page again.",
  ].join("\n");
}
