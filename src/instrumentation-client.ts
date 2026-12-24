// Sentry client-side init (browser).
// Conservative by design: no session replay, no PII, 10% trace sampling.
//
// The reporting library is fetched only when there is somewhere to report to.
// It used to be imported at the top, so every page of the site carried it in
// its first download while NEXT_PUBLIC_SENTRY_DSN was set nowhere (checked 15
// Dec 2026: not in the build, not on the server), and it reported to nobody.
import { redactInviteTokensDeep } from "@/lib/auth/invite-token-redact";
import { installDomGuard } from "@/lib/dom-guard";

// Before React starts: an element something else moved must not blank the page.
installDomGuard((what) => {
  void fetch("/api/debug-log", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source: "dom-guard",
      message: what.slice(0, 2000),
      path: window.location.pathname.slice(0, 500),
    }),
    keepalive: true,
  }).catch(() => {
    /* the page goes on without the log */
  });
});

type SentryModule = typeof import("@sentry/nextjs");
let sentry: SentryModule | null = null;

if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  void import("@sentry/nextjs").then((Sentry) => {
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      tracesSampleRate: 0.1,
      sendDefaultPii: false,
      // An invite link's token never leaves in an event (Skif DLE-24 S8).
      beforeSend: (event) => redactInviteTokensDeep(event),
      beforeSendTransaction: (event) => redactInviteTokensDeep(event),
      beforeBreadcrumb: (crumb) => redactInviteTokensDeep(crumb),
    });
    sentry = Sentry;
  });
}

// Instruments App Router navigations for performance traces, once loaded.
export const onRouterTransitionStart: SentryModule["captureRouterTransitionStart"] = (...args) =>
  sentry?.captureRouterTransitionStart(...args);
