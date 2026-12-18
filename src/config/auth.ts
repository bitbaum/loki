// Single source of truth for all auth and app route strings.
// Import from here — never hardcode "/sign-in" or "/today" in components.
export const ROUTES = {
  // Public app
  HOME: "/",
  // Auth
  SIGN_IN: "/sign-in",
  /** Where Auth.js sends a sign-in that did not finish (public: under /sign-in). */
  SIGN_IN_ERROR: "/sign-in/error",
  SIGN_UP: "/sign-up",
  FORGOT_PASSWORD: "/forgot-password",
  RESET_PASSWORD: "/reset-password",
  VERIFY_EMAIL: "/verify-email",
  ONBOARDING: "/onboarding",
  SIGN_OUT: "/sign-out",
  /** Where signing out ends: a resting page, reachable with no session. */
  SIGNED_OUT: "/signed-out",
  // Post-auth default: Loki's chat. The owner's call (2026-11-01): a good
  // chat, reachable in one step, is the screen that opens when people open
  // the app — say it, and the rest of the app is one tap away. It was
  // /today, a page to read before a person could say anything.
  APP_HOME: "/loki",
  // Where Loki Desktop desktop shell lands a signed-in operator. The
  // runner opens at OS startup and points at APP_URL (no path), so without
  // this it drops the owner on the marketing hero every morning — a pitch
  // page, not a place to say something. The same screen as everyone's.
  RUNNER_HOME: "/loki",
} as const;

/** Query flag that lets a Loki Desktop operator open the public marketing
 *  homepage on purpose (reviewing their own hero) instead of being bounced to
 *  RUNNER_HOME. Without it the landing page is unreachable inside the app. */
export const SITE_PREVIEW_PARAM = "site";

/**
 * Arriving from a site's widget ("This is my site — sign in with Loki",
 * /api/widget/owner): the sign-in page used to look exactly like any other,
 * and "Create one free" dropped the way back, so someone new landed on Loki's
 * onboarding and never returned to the site they were on (2026-10-16).
 */
export const WIDGET_SIGN_IN_PATH = "/api/widget/owner";

export const fromSiteWidget = (callbackUrl: string): boolean =>
  callbackUrl.startsWith(WIDGET_SIGN_IN_PATH);

/** A sign-in ⇄ sign-up link that keeps where to go afterwards. */
export function keepCallback(route: string, callbackUrl: string, fallback: string): string {
  return callbackUrl && callbackUrl !== fallback
    ? `${route}?callbackUrl=${encodeURIComponent(callbackUrl)}`
    : route;
}

/** Headings for every auth surface — pages import these, they do not invent copy. */
export const AUTH_COPY = {
  fromSite: {
    signIn:
      "You came from a website Loki works on. Sign in with the account that owns it — or that its owner shared it with — and you go straight back to the page you were on.",
    signUp:
      "New to Loki? Create an account and you go straight back to the site. If the site is someone else's, ask them to share it with you in Loki (Project → People) — until then you can still talk to Loki there as a visitor.",
  },
  forgot: {
    title: "Reset your password",
    sentTitle: "Check your email",
    sentDescription: (email: string) =>
      `If an account exists for ${email}, we've sent a reset link. Check your inbox (and spam folder).`,
  },
  reset: {
    title: "Choose a new password",
    doneTitle: "Password updated",
    doneDescription: "Your password has been reset. Redirecting to sign in…",
  },
  verify: {
    title: "Check your inbox",
    description: "We sent you a verification link. Click it to confirm your email.",
    successTitle: "Email verified",
    successDescription: "Your email address has been confirmed. You're all set.",
    expiredTitle: "Link expired",
    expiredDescription:
      "This verification link is invalid or has expired. Enter your email to get a new one.",
  },
} as const;
