import { fleetSurfaceHref, withTerminalView } from "@/lib/fleet-context";

/** Mirrors ContinueView / HANDOFF_MAX in widget/continue.ts. */
export const CONTINUE_VIEWS = ["chat", "terminal", "walk"] as const;
export type ContinueView = (typeof CONTINUE_VIEWS)[number];
export const CONTINUE_TEXT_MAX = 4000;

/**
 * Where "Continue in Loki" lands, inside Loki: the chat on this project with
 * the panel's thread in the composer (nothing is sent until the person
 * presses send — they came to develop the idea, not to fire it), or the
 * project's terminal. Pure, so the route stays a thin check-and-redirect.
 */
export function continueHref(
  projectKey: string,
  view: Exclude<ContinueView, "walk">,
  text: string | null,
): string {
  const base =
    view === "terminal"
      ? withTerminalView(fleetSurfaceHref("terminal", projectKey), "terminal")
      : fleetSurfaceHref("chat", projectKey);
  const q = text?.trim().slice(0, CONTINUE_TEXT_MAX);
  return q ? `${base}${base.includes("?") ? "&" : "?"}q=${encodeURIComponent(q)}` : base;
}

/**
 * "Let Loki walk it" (R23): the project's own review page, set to the page the
 * person was on. One walk system: the widget opens it, it does not have one.
 */
export function walkHref(projectId: string, here: string | null): string {
  const page = here && URL.canParse(here) ? new URL(here).pathname.slice(0, 500) : null;
  return `/projects/${projectId}/review${page ? `?page=${encodeURIComponent(page)}` : ""}`;
}
