/**
 * Loki on AccountKit's shared account runtime. Off until AUTH_RUNTIME=accountkit;
 * Auth.js stays authoritative until the import and the switch
 * (docs/architecture/accountkit-migration.md).
 */
import { createAuthRuntime } from "@bitbaum/accountkit/auth/next";
import { sharedRuntimeEnabled } from "@bitbaum/accountkit/auth/switch";
import { createAuthMailer } from "@bitbaum/accountkit/auth/mail";
import { APP_URL } from "@/config/brand";
import { db } from "@/db";
import { authTables } from "@/db/schema/accountkit";
import { verifyPassword } from "@/lib/password";
import { ensureLokiUser } from "./accounts";
import { lokiSignInHook } from "./sign-in-hook";
import { lokiSignupGate } from "./signup-gate-plugin";
import { lokiTokenSession } from "./token-session-plugin";
import { lokiDesktopWindow } from "./desktop-window-plugin";
import { lokiEmailChange } from "./email-change-plugin";
import { lokiSessionIp } from "./session-ip-plugin";
import { LOKI_GITHUB_SIGN_IN } from "./runtime-options";

/** The public origin every redirect and every AccountKit origin check uses. */
export function siteUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.AUTH_URL || env.NEXTAUTH_URL || APP_URL).replace(/\/$/, "");
}

/** Loki's own pre-AccountKit format (src/lib/password.ts): scrypt, `<hex>.<salt>`. */
export const lokiPasswordFormat = {
  matches: (hash: string) => /^[0-9a-f]{128}\.[0-9a-f]{32}$/.test(hash),
  verify: verifyPassword,
};

const site = { url: siteUrl(), title: "Loki", slug: "loki" };

// Account mail through the fleet transport (RESEND_*).
const mailer = createAuthMailer({ site });

// The secret is BETTER_AUTH_SECRET, or the AUTH_SECRET the box already holds.
export const sharedAuth = createAuthRuntime({
  site,
  mail: mailer,
  isDatabaseConfigured: (env) => sharedRuntimeEnabled(env) && Boolean(env.DATABASE_URL),
  getDatabase: () => db,
  schema: authTables,
  // Imported hashes keep working, and Loki's own writers keep writing them.
  legacyPassword: lokiPasswordFormat,
  // users.id is a uuid that every Loki table references.
  ids: "uuid",
  onAccountCreated: ensureLokiUser,
  // GitHub signs in through Loki's own app, as it did on Auth.js (the owner
  // chose to keep it, 2026-11-02), with the grant "Start a new project" and the
  // repository features act with (see the GitHub provider in src/auth.ts).
  githubSignIn: LOKI_GITHUB_SIGN_IN,
  githubScopes: ["repo", "workflow"],
  // Loki deletes a person itself (DELETE /api/me: every table, the mirror
  // removes the shared row), so the account panel offers Loki's own button.
  accountDeletion: false,
  // Loki's row and bootstrap after every new session, whatever the way in;
  // no new person while sign-ups are closed (lib/auth/signup-gate.ts; after
  // the sign-in hook, so its refusal also lands on the waitlist); and a
  // browser session opened with an agent's token (lib/auth/token-session.ts);
  // and the client's address on every session row (./session-ip-plugin.ts);
  // and the rules around changing the address (./email-change-plugin.ts).
  plugins: [
    lokiSignInHook(),
    lokiSignupGate(),
    lokiTokenSession(),
    lokiDesktopWindow(),
    lokiSessionIp(),
    lokiEmailChange(),
  ],
});
