/**
 * One story on the public pages (redesign PRD 6.1.1, "One story while
 * sign-ups and payments are closed"). While sign-ups are paused the one
 * action is "Join the waitlist"; the header, the phone menu, the landing and
 * the blocks that end each page used to say "Start a project" and "Free
 * while in beta" beside a paused sign-up.
 *
 * Pure. A server component reads `signupsOpen()` (lib/auth/signup-gate) once
 * and passes the answer in; nothing here reads the environment, so the same
 * words are drawn on the server and in the browser.
 */
import { ROUTES } from "@/config/auth";
import { APP_NAME } from "@/config/brand";
import { WAITLIST_PATH } from "@/lib/auth/signup-gate";

export type StoryLink = { label: string; href: string };

/** The one action for someone with no account. */
export function startAction(signupsAreOpen: boolean): StoryLink {
  return signupsAreOpen
    ? { label: "Start a project", href: ROUTES.SIGN_UP }
    : { label: "Join the waitlist", href: WAITLIST_PATH };
}

/**
 * A link as this visitor should see it. Signed in, a link into an account is
 * the way into Loki. Signed out while sign-ups are paused, a link to sign-up
 * is the waitlist, in the waitlist's words. Every other link is left alone.
 */
export function storyLink<T extends StoryLink>(
  link: T,
  visitor: { signedIn: boolean; signupsAreOpen: boolean },
): T {
  const intoAccount = link.href === ROUTES.SIGN_UP || link.href === ROUTES.SIGN_IN;
  if (visitor.signedIn) {
    return intoAccount
      ? ({ ...link, label: `Open ${APP_NAME}`, href: ROUTES.APP_HOME } as T)
      : link;
  }
  if (!visitor.signupsAreOpen && link.href === ROUTES.SIGN_UP) {
    return { ...link, ...startAction(false) } as T;
  }
  return link;
}

/** What a visitor is told while sign-ups are paused, wherever the waitlist is offered. */
export const PAUSED_LINE =
  "Sign-up is paused for now. Leave your email, and we'll invite you when it reopens.";

/** The block that ends a public page. */
export function finalCta(
  signupsAreOpen: boolean,
  whenOpen: { title: string; note: string; cta: string },
): { title: string; note: string; cta: string; href: string } {
  if (signupsAreOpen) return { ...whenOpen, href: ROUTES.SIGN_UP };
  return {
    title: "Join the waitlist.",
    note: PAUSED_LINE,
    cta: startAction(false).label,
    href: WAITLIST_PATH,
  };
}

/**
 * The small line above the landing's headline. While paused it does not say
 * "free": nothing can be started, so nothing is being offered free.
 */
export function positioningLine(
  signupsAreOpen: boolean,
  whenOpen: { long: string; short: string },
): { long: string; short: string } {
  if (signupsAreOpen) return whenOpen;
  const drop = (line: string) =>
    line
      .split(" · ")
      .filter((part) => !/\bfree\b/i.test(part))
      .join(" · ");
  return { long: drop(whenOpen.long), short: drop(whenOpen.short) };
}

/**
 * The landing's first screen (PRD 6.1.1, sheets v5-landing-paused-*).
 * Someone with an account, and everyone while sign-ups are open, gets the
 * composer: say what you want. A visitor while sign-ups are paused gets the
 * waitlist's email field there instead, and no counters: the sheets draw none
 * there (6.1.1, D52). Where they do show, they say where they come from.
 */
export function landingHero(visitor: { signedIn: boolean; signupsAreOpen: boolean }): {
  action: "composer" | "waitlist";
  counters: boolean;
} {
  const paused = !visitor.signedIn && !visitor.signupsAreOpen;
  return { action: paused ? "waitlist" : "composer", counters: !paused };
}
