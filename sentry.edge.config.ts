// Sentry edge-runtime init (middleware/proxy, edge routes).
// Env-gated: without NEXT_PUBLIC_SENTRY_DSN the SDK is disabled and no-ops.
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
