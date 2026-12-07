// Sentry client-side init (browser).
// Env-gated: without NEXT_PUBLIC_SENTRY_DSN the SDK is disabled and no-ops.
// Conservative by design: no session replay, no PII, 10% trace sampling.
import * as Sentry from "@sentry/nextjs";
import { redactInviteTokensDeep } from "@/lib/auth/invite-token-redact";

Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: 0.1,
  sendDefaultPii: false,
  // An invite link's token never leaves in an event (Skif DLE-24 S8).
  beforeSend: (event) => redactInviteTokensDeep(event),
  beforeSendTransaction: (event) => redactInviteTokensDeep(event),
  beforeBreadcrumb: (crumb) => redactInviteTokensDeep(crumb),
});

// Instruments App Router navigations for performance traces.
export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
