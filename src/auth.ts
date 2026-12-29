import { randomUUID } from "node:crypto";
import { isDemoEmail } from "@/config/demo";
import { INVITE_COOKIE, offerInviteRebind, inviteWouldAdmit } from "@/lib/auth/signup-invites";
import NextAuth, { type Session } from "next-auth";
import GitHub from "next-auth/providers/github";
import { ROUTES } from "@/config/auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { and, eq, sql } from "drizzle-orm";
// db required here for DrizzleAdapter — not avoidable
import { db } from "@/db";
import { users, accounts, sessions, verificationTokens } from "@/db/schema";
import { verifyPassword } from "@/lib/password";
import {
  getOperatorUser,
  getUserById,
  getUserByEmail,
  updateUser,
  setUserOrangeCatActorId,
  type UpdateUserInput,
} from "@/db/queries/users";
import { cancelAccountDeletion } from "@/db/queries/account-deletion";
import { logDebug } from "@/db/queries/debug-logs";
import { healReturningUserOnboarding, onboardingCompleteFlag } from "@/lib/onboarding-heal";
import { bootstrapAfterSignIn } from "@/lib/auth/bootstrap";
import { sharedRuntimeEnabled } from "@bitbaum/accountkit/auth/switch";
import { compat } from "@/lib/auth/shared/compat";
import { isOpenSharedPath } from "@/lib/auth/shared/open-paths";
import { sharedAuth } from "@/lib/auth/shared/runtime";
import type { NextRequest } from "next/server";
import { redirect } from "next/navigation";
import { isValidUuid } from "@/lib/utils";
import { verifyTicket } from "@/lib/x-oauth1";
import { findOrCreateTwitterUser } from "@/db/queries/oauth-x";
import { getEnabledAuthProviders } from "@/lib/auth-providers";
import { ORANGECAT_OAUTH_ISSUER } from "@/config/orangecat";
import { persistOAuthTokens, type OAuthTokenSet } from "@/lib/auth/persist-oauth-tokens";
import { orangecatProvider, withOrangecatIdentity } from "@bitbaum/accountkit/orangecat";
import { orangecatUserStore } from "@/lib/auth/orangecat-store";
import {
  authJsSignInRedirect,
  gateAdapterCreateUser,
  hasAuthJsSessionCookie,
} from "@/lib/auth/authjs-signup-gate";
import { isSignupsPausedError } from "@/lib/auth/signup-gate";
import { cookies } from "next/headers";

// Enabled-provider predicates, shared with the sign-in page (src/app/sign-in)
// so a rendered button can never drift from the mounted provider.
const enabledProviders = getEnabledAuthProviders();

/**
 * Auth.js wraps every authorize()→null return in a generic CredentialsSignin
 * error whose message is just "Read more at https://errors.authjs.dev/...",
 * which makes debug_logs forensics worthless when a user can't sign in.
 * This helper records the actual failure reason (provider + reason + identifier
 * minus password) BEFORE returning null, so the operator can tell apart
 * brute-force vs forgotten-password vs missing-account at a glance.
 */
function logAuthReject(
  provider: "local" | "email-password" | "user-password" | "x-1a",
  reason:
    "missing-input" | "user-not-found" | "no-password-hash" | "wrong-password" | "signups-paused",
  identifier?: string | null,
): null {
  logDebug({
    source: "auth.authorize",
    level: "warn",
    message: `credentials rejected: ${provider} / ${reason}`,
    meta: { provider, reason, identifier: identifier ?? null },
  });
  return null;
}

/**
 * Companion to logAuthReject — records the matching success event so that
 * a 5-reject / 1-accept burst reads as "forgotten password recovered" and
 * a 5-reject / 0-accept burst reads as "locked out OR attacker bailed".
 * Without this, reject events float alone and the pair correlation is lost.
 */
function logAuthAccept(
  provider: "local" | "email-password" | "user-password" | "x-1a",
  identifier: string | null | undefined,
  userId: string,
): void {
  logDebug({
    source: "auth.authorize",
    level: "info",
    message: `credentials accepted: ${provider}`,
    meta: { provider, identifier: identifier ?? null, userId },
  });
}

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      name: string | null;
      email: string | null;
      image: string | null;
      username: string | null;
      onboardedAt: Date | null;
      onboardingComplete?: boolean;
      emailVerified?: Date | null;
      /**
       * Set in the session callback from the JWT's own email claim rather than
       * read off session.user.email at the call site — the demo gate in
       * authorized() must not depend on NextAuth's internal population order,
       * because a gate whose subject is silently undefined enforces nothing.
       */
      isDemo?: boolean;
      /**
       * A session opened with an agent's `ck_` token (lib/auth/token-session.ts):
       * the token's power, no more. Set only on the shared runtime.
       */
      viaToken?: boolean;
      /** When this person last signed in. Away settings need a fresh one. */
      signedInAt?: number | null;
      /** Server id for this sign-in. Fresh authentication is stored against it. */
      sid?: string | null;
    };
  }
}

declare module "@auth/core/jwt" {
  interface JWT {
    onboardingComplete?: boolean;
    signedInAt?: number;
    sid?: string;
  }
}

const nextAuth = NextAuth({
  // An OrangeCat sign-in resolves its user by the OIDC `sub` alone — never by
  // email (lib/auth/orangecat-store.ts). keepTokens: the accounts row still
  // stores the OrangeCat token set, which powers publish/promote/wallet.
  // No new person while sign-ups are closed (lib/auth/authjs-signup-gate.ts).
  adapter: gateAdapterCreateUser(
    withOrangecatIdentity(
      DrizzleAdapter(db, {
        usersTable: users,
        accountsTable: accounts,
        sessionsTable: sessions,
        verificationTokensTable: verificationTokens,
      }),
      orangecatUserStore,
      { keepTokens: true },
    ),
  ),
  // Persist Auth.js error events to the database — the host's runtime logs
  // aren't reliably reachable from this environment, and an auth failure that
  // can't be diagnosed is functionally a P0. Low write volume in steady state
  // (only fires on actual errors).
  logger: {
    error: (err) => {
      console.error("[auth.logger.error]", err?.name, err?.message, err);
      // Suppress the redundant catch-all row for CredentialsSignin — the
      // authorize() helpers already wrote a structured warn row with
      // provider/reason/identifier via logAuthReject; this row would only
      // add the useless "Read more at https://errors.authjs.dev/..."
      // message we replaced. Other error types (MissingCSRF, AccessDenied,
      // OAuthCallbackError, system errors) still flow through — they have
      // no dedicated logger and this is their only debug_logs surface.
      // Halves the row count on credentials brute-force bursts; verified
      // live by triggering a credentials reject and observing only the
      // auth.authorize row land.
      if ((err as { type?: string })?.type === "CredentialsSignin") return;
      const unwrapCause = (c: unknown, depth = 0): unknown => {
        if (!c || depth > 4) return c;
        if (c instanceof Error) {
          return {
            name: c.name,
            message: c.message,
            stack: c.stack?.split("\n").slice(0, 6).join("\n"),
            cause: unwrapCause((c as { cause?: unknown }).cause, depth + 1),
          };
        }
        if (typeof c === "object") {
          try {
            return JSON.parse(
              JSON.stringify(c, (_, v) =>
                v instanceof Error ? { name: v.name, message: v.message, stack: v.stack } : v,
              ),
            );
          } catch {
            // JSON.stringify can throw on circular references (Auth.js internal
            // errors carry context refs that loop), BigInt values, etc. The old
            // fallback was `String(c)` which gave a useless "[object Object]"
            // and erased every signal — verified live in a 2026-05-19 accessdenied
            // entry whose only diagnostic was that literal string. Extract a
            // best-effort shape: constructor name plus the string/number/boolean
            // own-properties, plus any nested Error message.
            try {
              const o = c as Record<string, unknown>;
              const shape: Record<string, unknown> = {
                __ctor: (o?.constructor as { name?: string })?.name ?? "Object",
              };
              for (const k of Object.keys(o)) {
                const v = o[k];
                if (v instanceof Error) shape[k] = { name: v.name, message: v.message };
                else if (
                  typeof v === "string" ||
                  typeof v === "number" ||
                  typeof v === "boolean" ||
                  v === null
                )
                  shape[k] = v;
              }
              return shape;
            } catch {
              return String(c);
            }
          }
        }
        return c;
      };
      const meta: Record<string, unknown> = {
        name: err?.name,
        type: (err as { type?: string })?.type,
        stack: err?.stack?.split("\n").slice(0, 8).join("\n"),
      };
      if (err?.cause) meta.cause = unwrapCause(err.cause);
      db.execute(
        sql`
        INSERT INTO debug_logs (source, level, message, meta)
        VALUES ('auth', 'error', ${err?.message ?? String(err)}, ${JSON.stringify(meta)}::jsonb)
      `,
      ).catch(() => {});
    },
  },
  events: {
    async signOut(message) {
      // A copied Auth.js cookie can outlive the browser's sign-out. Drop the
      // stamp so that cookie cannot still count as a fresh sign-in.
      const token = "token" in message ? message.token : null;
      const userId = token && typeof token.id === "string" ? token.id : "";
      const sid = token && typeof token.sid === "string" ? token.sid : "";
      if (!userId || !sid) return;
      const { clearFreshAuth } = await import("@/lib/fresh-auth");
      await clearFreshAuth(userId, `authjs:${sid}`).catch(() => {});
    },
    async signIn(message) {
      // Org bootstrap moved here from the signIn callback — at this point
      // `user.id` is the DB UUID (handleLoginOrRegister has run), so org
      // queries that join on uuid columns are safe.
      const account = (message as { account?: { provider?: string; providerAccountId?: string } })
        .account;

      // FIRST, and in its own try: store what this sign-in just handed us.
      //
      // The adapter writes tokens only on the FIRST link, so without this a
      // re-authorization — the remedy every broken-link message points at —
      // signs the person in and changes nothing. Measured on prod: five fresh
      // OrangeCat token sets issued in one day, all discarded, while the
      // stored link stayed dead (lib/auth/persist-oauth-tokens.ts).
      //
      // Alone, because the onboarding heal and the org bootstrap below share
      // one try/catch that swallows what it catches. Behind them, a failure in
      // work this does not depend on would silently cost the credential write
      // — and the whole point of this call is that it is the only way a broken
      // link can be repaired at all.
      try {
        if (message.user?.id) {
          await persistOAuthTokens(account as OAuthTokenSet, message.user.id);
        }
      } catch (e) {
        db.execute(
          sql`
          INSERT INTO debug_logs (source, level, message, meta)
          VALUES ('auth', 'event:signIn-persist-tokens', ${(e as Error)?.message ?? String(e)},
                  ${JSON.stringify({ userId: message.user?.id, provider: account?.provider })}::jsonb)
        `,
        ).catch(() => {});
      }

      try {
        if (message.user?.id) {
          const existing = await getUserById(message.user.id);

          // Cross-product identity bridge: on an OrangeCat OIDC sign-in the
          // providerAccountId IS the OrangeCat actor_id (id_token.sub). Persist
          // it so the rest of the app can resolve "this FC user = that OC actor"
          // without joining through the accounts table. Idempotent — same value
          // every sign-in.
          if (
            account?.provider === "orangecat" &&
            account.providerAccountId &&
            isValidUuid(account.providerAccountId) &&
            existing?.orangecatActorId !== account.providerAccountId
          ) {
            await setUserOrangeCatActorId(message.user.id, account.providerAccountId);
          }

          // Re-linking must REPLACE the stored credential, not just the session.
          //
          // Auth.js writes the OAuth token set through the adapter's
          // linkAccount(), and linkAccount only runs when the link is NEW. Sign
          // in again on an account that is already linked and the fresh
          // access/refresh tokens are simply discarded — the row keeps whatever
          // it had, including a refresh_token that OrangeCat already refused.
          //
          // That made the Settings "Reconnect" button unable to fix the thing it
          // names. Measured on prod 2026-09-22: the round-trip completed
          // (callback 200, redirect back to /settings), and the row still had
          // refresh_token NULL and expires_at five days in the past, so
          // getOrangeCatLink() still returned null and the row still read "Needs
          // reconnecting". The only way out was Disconnect-then-Connect, which
          // is a dead end nobody would guess at.
          //
          // Upsert-on-sign-in rather than unlink-then-relink: a delete first
          // would leave the account unlinked if the round-trip failed halfway.
          const fresh = account as
            | {
                provider?: string;
                providerAccountId?: string;
                access_token?: string;
                refresh_token?: string;
                expires_at?: number;
                scope?: string;
                id_token?: string;
                token_type?: string;
              }
            | undefined;
          if (fresh?.provider === "orangecat" && fresh.providerAccountId && fresh.access_token) {
            await db
              .update(accounts)
              .set({
                access_token: fresh.access_token,
                // Only overwrite the refresh token when the provider sent one —
                // an OIDC round-trip that omits it must not blank a good one.
                ...(fresh.refresh_token ? { refresh_token: fresh.refresh_token } : {}),
                ...(fresh.expires_at !== undefined ? { expires_at: fresh.expires_at } : {}),
                ...(fresh.scope ? { scope: fresh.scope } : {}),
                ...(fresh.id_token ? { id_token: fresh.id_token } : {}),
                ...(fresh.token_type ? { token_type: fresh.token_type } : {}),
              })
              .where(
                and(
                  eq(accounts.provider, "orangecat"),
                  eq(accounts.providerAccountId, fresh.providerAccountId),
                ),
              );
          }

          await bootstrapAfterSignIn(
            message.user as { id: string; name?: string | null; email?: string | null },
          );
        }
      } catch (e) {
        // Org bootstrap failures must not block sign-in. They'll surface in
        // debug_logs but the user still lands authenticated.
        db.execute(
          sql`
          INSERT INTO debug_logs (source, level, message, meta)
          VALUES ('auth', 'event:signIn-org-bootstrap', ${(e as Error)?.message ?? String(e)},
                  ${JSON.stringify({ userId: message.user?.id, name: (e as Error)?.name })}::jsonb)
        `,
        ).catch(() => {});
      }
    },
  },
  // Allow localhost and any host when AUTH_TRUST_HOST=true. Caddy terminates
  // TLS in front of the app on the box, where scripts/hetzner/gen-env.sh writes
  // this var. EVERY other entry point has to set it too: unset, Auth.js answers
  // /api/auth/session with 500 UntrustedHost and no page can read a session.
  // This comment used to claim the local production server set it — it did not,
  // and neither did .env.example or docker-compose.yml, so a clean checkout
  // came up broken on the documented path. Compared as the exact string
  // "true", so "1" is not a truthy value here.
  trustHost: process.env.AUTH_TRUST_HOST === "true",
  // JWT strategy required for Credentials provider to work alongside DB adapter
  session: { strategy: "jwt" },
  providers: [
    // "Login with OrangeCat" — OIDC against the OrangeCat authorization server
    // (the identity SSOT; see docs/architecture/cross-product-identity-bridge.md
    // Part A). Endpoints are discovered from the issuer's
    // /.well-known/openid-configuration; id_token.sub is the user's OrangeCat
    // actor_id, persisted to users.orangecatActorId in events.signIn below.
    // Requesting the capability scopes here is the "one consent" grant: the
    // adapter stores the access token on the accounts row, which later powers
    // project publish + timeline promote without a separate API-key step.
    ...(enabledProviders.orangecat
      ? [
          // The shared provider (@bitbaum/accountkit/orangecat): client_secret_post,
          // PKCE, and a profile WITHOUT email, so Auth.js never looks a Loki
          // account up — or patches one — by an address OrangeCat did not verify.
          orangecatProvider({
            clientId: process.env.ORANGECAT_OAUTH_CLIENT_ID!,
            clientSecret: process.env.ORANGECAT_OAUTH_CLIENT_SECRET!,
            issuer: ORANGECAT_OAUTH_ISSUER,
            // service.write: a partner booked through the studio is paid through a
            // service in THEIR name (lib/integrations/orangecat-fee-service.ts).
            scopes:
              "openid profile email project.read project.write service.write timeline.write wallet.read",
          }),
        ]
      : []),
    // Conditionally mounted (like Google/X) so a missing key pair cleanly
    // drops the provider instead of mounting it with empty-string creds that
    // fail opaquely on use. env.ts also flags a half-set pair loudly at boot.
    ...(enabledProviders.github
      ? [
          GitHub({
            clientId: process.env.GITHUB_CLIENT_ID!,
            clientSecret: process.env.GITHUB_CLIENT_SECRET!,
            // Never: an address is not an identity (DLE-24). A second provider joins
            // an account only by a signed-in person linking it.
            allowDangerousEmailAccountLinking: false,
            // Scopes:
            //   read:user + user:email — sign-in identity (Auth.js defaults)
            //   repo                   — create + read + write private and public
            //                            repos. Required by /api/projects/create-
            //                            with-github (the "Start a new project"
            //                            flow on /control) and by /api/github/repos
            //                            for listing repos including private ones.
            // Without `repo`, GitHub returns 404 from POST /user/repos rather than
            // a clear 403 (security-through-obscurity on their side). Surfaced
            // during dogfood 2026-06-05 as "GitHub API rejected the create (404)".
            // Existing tokens minted before this change won't pick up the new
            // scope automatically — users must sign out + sign back in to re-mint.
            // `workflow`: without it GitHub refuses to create or update
            // .github/workflows/* with this token, so kickoff could seed a
            // starter but never its deploy shim — every fresh site sat with
            // no CD until someone pushed the file by hand (velokiosk-sep10,
            // 2026-09-10). Existing sessions keep the old grant until they
            // sign in with GitHub again.
            authorization: { params: { scope: "read:user user:email repo workflow" } },
          }),
        ]
      : []),
    ...(enabledProviders.google
      ? [
          Google({
            clientId: process.env.GOOGLE_CLIENT_ID!,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
            // Never: an address is not an identity (DLE-24). A second provider joins
            // an account only by a signed-in person linking it.
            allowDangerousEmailAccountLinking: false,
          }),
        ]
      : []),
    // X / Twitter login uses OAuth 1.0a (see the "x-1a" Credentials provider
    // below + src/app/api/x-login/*). The OAuth 2.0 Twitter provider was
    // removed because X's /i/oauth2/authorize 503s for Pay-Per-Use accounts.
    Credentials({
      id: "local",
      name: "Local access",
      credentials: {
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        // Structural gate matching the UI tab in src/app/sign-in/page.tsx.
        // The "local" provider authenticates against the default-user row
        // using LOCAL_AUTH_PASSWORD — useful for local cockpit-app installs
        // (founder dev box, single-tenant deployments) but a brute-force
        // attack surface on the public cloud where LOCAL_AUTH_PASSWORD also
        // happens to be set for legacy reasons. Require explicit opt-in via
        // ENABLE_OWNER_KEY=1 so a stray env var on cloud can't expose this
        // path. UI gate hides the tab; this runtime gate stops direct POSTs.
        if (process.env.ENABLE_OWNER_KEY !== "1") {
          return logAuthReject("local", "user-not-found");
        }

        const supplied = credentials.password as string | undefined;
        if (!supplied) return logAuthReject("local", "missing-input");

        const user = await getOperatorUser();
        if (!user) return logAuthReject("local", "user-not-found");

        // Env var takes priority (quick local dev). Falls back to DB hash (packaged installs).
        const envPassword = process.env.LOCAL_AUTH_PASSWORD;
        const ok = envPassword
          ? supplied === envPassword
          : user.passwordHash
            ? await verifyPassword(supplied, user.passwordHash)
            : false;

        if (!ok)
          return logAuthReject(
            "local",
            envPassword || user.passwordHash ? "wrong-password" : "no-password-hash",
            user.email,
          );
        logAuthAccept("local", user.email, user.id);
        return { id: user.id, email: user.email ?? "", name: user.name ?? "Local user" };
      },
    }),
    // Used by the sign-in form for multi-user email + password authentication.
    Credentials({
      id: "email-password",
      name: "Email and password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const email = credentials.email as string | undefined;
        const password = credentials.password as string | undefined;
        if (!email || !password) return logAuthReject("email-password", "missing-input", email);

        const user = await getUserByEmail(email);
        if (!user) return logAuthReject("email-password", "user-not-found", email);
        if (!user.passwordHash) return logAuthReject("email-password", "no-password-hash", email);

        const ok = await verifyPassword(password, user.passwordHash);
        if (!ok) return logAuthReject("email-password", "wrong-password", email);
        logAuthAccept("email-password", email, user.id);
        return { id: user.id, email: user.email ?? "", name: user.name ?? "" };
      },
    }),
    // Used by the invite acceptance flow to sign in the newly-created invited user.
    Credentials({
      id: "user-password",
      name: "User password",
      credentials: {
        userId: { label: "User ID", type: "text" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        const userId = credentials.userId as string | undefined;
        const password = credentials.password as string | undefined;
        if (!userId || !password) return logAuthReject("user-password", "missing-input", userId);

        const user = await getUserById(userId);
        if (!user) return logAuthReject("user-password", "user-not-found", userId);
        if (!user.passwordHash) return logAuthReject("user-password", "no-password-hash", userId);

        const ok = await verifyPassword(password, user.passwordHash);
        if (!ok) return logAuthReject("user-password", "wrong-password", userId);
        logAuthAccept("user-password", userId, user.id);
        return { id: user.id, email: user.email ?? "", name: user.name ?? "" };
      },
    }),
    // "Sign in with X" via OAuth 1.0a. The custom flow in src/app/api/x-login/*
    // completes the 1.0a dance and sets a signed `x1_ticket` httpOnly cookie;
    // this provider verifies it and resolves the user. X OAuth2 is unusable on
    // this account (Pay-Per-Use 503s the authorize endpoint), so login uses the
    // still-free 1.0a path. The ticket — not raw credentials — is the secret, so
    // a direct POST to this provider without a valid cookie is rejected.
    Credentials({
      id: "x-1a",
      name: "X",
      credentials: {},
      async authorize(_credentials, request) {
        const cookieHeader = request?.headers?.get("cookie") ?? "";
        const match = cookieHeader.match(/(?:^|;\s*)x1_ticket=([^;]+)/);
        if (!match) return logAuthReject("x-1a", "missing-input");
        const data = verifyTicket(decodeURIComponent(match[1]));
        if (!data) return logAuthReject("x-1a", "wrong-password");
        let user: Awaited<ReturnType<typeof findOrCreateTwitterUser>>;
        try {
          user = await findOrCreateTwitterUser(data.xId, data.handle);
        } catch (error) {
          if (isSignupsPausedError(error)) return logAuthReject("x-1a", "signups-paused");
          throw error;
        }
        logAuthAccept("x-1a", data.handle, user.id);
        return { id: user.id, email: user.email ?? "", name: user.name ?? data.handle };
      },
    }),
  ],
  pages: {
    signIn: ROUTES.SIGN_IN,
    signOut: ROUTES.SIGN_OUT,
    // Was Auth.js's bare "Error" page.
    error: ROUTES.SIGN_IN_ERROR,
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      // Linking a provider while already signed in creates a credential.
      // A stale session must not do that, or it could then pass re-auth.
      const linking = hasAuthJsSessionCookie(
        (await cookies()).getAll().map((cookie) => cookie.name),
      );
      if (linking && (account?.type === "oauth" || account?.type === "oidc")) {
        const { personSignedInFreshly } = await import("@/lib/session");
        if (!(await personSignedInFreshly())) return false;
      }
      // While sign-ups are closed a first-time OAuth/OIDC visitor goes to the
      // waitlist; the adapter's createUser refuses them regardless.
      const waitlist = await authJsSignInRedirect(
        {
          user,
          account,
          hasSessionCookie: hasAuthJsSessionCookie(
            (await cookies()).getAll().map((cookie) => cookie.name),
          ),
        },
        {
          userExists: async (id) => Boolean(await getUserById(id)),
          // An invitation for this address, by the invite cookie's token
          // (lib/auth/signup-invites.ts); the adapter's createUser takes it.
          inviteAdmits: async (email) =>
            inviteWouldAdmit((await cookies()).get(INVITE_COOKIE)?.value ?? null, email).catch(
              () => false,
            ),
          // Only an address the provider says it VERIFIED (OIDC's
          // email_verified) may be offered for the confirm step (S7); GitHub
          // on Auth.js says nothing, so it meets the waitlist (fail closed).
          inviteForAnotherAddress: async (email) =>
            offerInviteRebind(
              (await cookies()).get(INVITE_COOKIE)?.value ?? null,
              email,
              (profile as { email_verified?: unknown } | undefined)?.email_verified === true,
            ).catch(() => false),
        },
      );
      if (waitlist) return waitlist;
      // CRITICAL: at this point in the OAuth flow, user.id is the OAuth provider's
      // id (e.g. GitHub's numeric "41178744"), NOT the DB UUID. Passing it to any
      // query that joins on a uuid column trips PostgreSQL — which Auth.js wraps as
      // AccessDenied. Resolve to the DB user via email before any uuid-typed write.
      // Org bootstrap (which needs the real UUID) lives in events.signIn below.
      // "oidc" too: OrangeCat's provider type is oidc, and gating on "oauth"
      // alone silently skipped this backfill for every OrangeCat sign-in.
      if ((account?.type === "oauth" || account?.type === "oidc") && user.email) {
        const existingUser = await getUserByEmail(user.email);
        // Only the account this provider is already LINKED to (Auth.js hands
        // the stored user, its uuid, when it is): a provider's claim about an
        // address never edits, or verifies, someone else's account.
        if (existingUser && user.id === existingUser.id) {
          const patch: UpdateUserInput = {};
          const oauthImage = (user as { image?: string | null }).image;
          if (!existingUser.image && oauthImage) patch.image = oauthImage;
          if (!existingUser.name && user.name) patch.name = user.name;
          // GitHub/Google only hand us an email they have already verified.
          if (!existingUser.emailVerified) patch.emailVerified = new Date();
          if (Object.keys(patch).length > 0) {
            await updateUser(existingUser.id, patch);
          }
        }
      }
      return true;
    },
    async jwt({ token, user, trigger }) {
      const email = user?.email ?? (token.email as string | undefined);
      const userId = user?.id ?? (token.id as string | undefined);

      // Fast path: reuse the cached token on normal requests to avoid a
      // per-request DB amplifier (getUserById + heal). BUT only while the token
      // still maps to a real user — a reseed/restore can orphan a valid JWT
      // (same root cause resolveSessionUserId handles for the data path). When
      // the cached id points at a wiped user, fall through to re-resolve by
      // email so the session's id + username self-heal to the real account,
      // instead of presenting stale claims (a stale username 404'd the user's
      // own /u/<username> profile even though it owned all their projects).
      if (!user?.id && trigger !== "update") {
        const cachedId = token.id as string | undefined;
        if (cachedId && isValidUuid(cachedId)) {
          const u = await getUserById(cachedId);
          // Fast path only while the cached token is fully in sync with the DB.
          // Orphaned id (reseed/restore) OR drifted username/name (e.g. the
          // operator renamed to a pseudonym) both fall through to refresh, so
          // the session — and the public /u/<username> it links to — self-heal.
          if (
            u &&
            (u.username ?? null) === (token.username ?? null) &&
            (u.name ?? null) === (token.name ?? null)
          ) {
            // emailVerified can change without a name/username edit (the
            // verify-email link). Stamp it from the row we already loaded so
            // the optional recovery banner disappears without a sign-out.
            token.emailVerified = u.emailVerified ?? null;
            return token;
          }
        }
        // else fall through to email recovery + refresh below
      }

      let dbUser = userId && isValidUuid(userId) ? await getUserById(userId) : null;
      if (!dbUser && email) {
        dbUser = await getUserByEmail(email);
      }
      // Signing in is how a deletion is undone (PRD 6.12). Only a fresh
      // sign-in (`user` is set): an older session does not bring it back.
      if (dbUser?.deletionScheduledAt && user?.id) {
        await cancelAccountDeletion(dbUser.id).catch(() => false);
      }
      if (user?.id) {
        token.signedInAt = Date.now();
        token.sid = randomUUID();
        const sid = token.sid;
        const userId = user.id;
        const linking = hasAuthJsSessionCookie(
          (await cookies()).getAll().map((cookie) => cookie.name),
        );
        // A link while already signed in is not a fresh sign-in.
        if (!linking && typeof sid === "string" && userId) {
          void import("@/lib/fresh-auth").then(({ stampFreshAuth }) =>
            stampFreshAuth(userId, `authjs:${sid}`),
          );
        }
      }
      if (dbUser) {
        dbUser = await healReturningUserOnboarding(dbUser);
        token.id = dbUser.id;
        token.email = dbUser.email ?? email ?? null;
        token.name = dbUser.name ?? token.name ?? null;
        token.username = dbUser.username ?? null;
        token.onboardedAt = dbUser.onboardedAt ?? null;
        token.onboardingComplete = onboardingCompleteFlag(dbUser);
        token.emailVerified = dbUser.emailVerified ?? null;
      } else if (email) {
        token.email = email;
      }
      return token;
    },
    session({ session, token }) {
      return {
        ...session,
        user: {
          ...session.user,
          id: (token.id as string) ?? "",
          username: (token.username as string | null) ?? null,
          onboardedAt: (token.onboardedAt as Date | null) ?? null,
          onboardingComplete: token.onboardingComplete === true,
          emailVerified: (token.emailVerified as Date | null) ?? null,
          // This callback REPLACES auth.config's, so every field the client
          // reads must be set here too. isDemo was set only there, and the
          // browser never learned it was the demo: the "you're in the demo"
          // strip never rendered, so blocked controls read as a broken app.
          isDemo: isDemoEmail(token.email as string | null | undefined),
          signedInAt: typeof token.signedInAt === "number" ? token.signedInAt : null,
          sid: typeof token.sid === "string" ? token.sid : null,
        },
      };
    },
  },
});

export const { signOut } = nextAuth;

/**
 * Who is signed in. One reader for both runtimes: AccountKit's shared session
 * with AUTH_RUNTIME=accountkit, the Auth.js JWT otherwise. Same shape either
 * way (docs/architecture/accountkit-migration.md).
 */
export async function auth(): Promise<Session | null> {
  return sharedRuntimeEnabled() ? compat.currentSession() : nextAuth.auth();
}

/**
 * Server-side sign-in (the studio's "Continue with OrangeCat"). On the shared
 * runtime the round-trip starts at the bridge's GET entry, which signs in or,
 * for a signed-in person, links.
 */
export async function signIn(
  provider: string,
  options: { redirectTo?: string } = {},
): Promise<never | void> {
  if (!sharedRuntimeEnabled()) return nextAuth.signIn(provider, options);
  const next = encodeURIComponent(options.redirectTo ?? "/");
  redirect(`/api/auth/signin/${provider}?callbackUrl=${next}`);
}

/**
 * /api/auth/*: AccountKit answers when the shared runtime is on — through the
 * compat layer, except passkeys, the second factor and the sign-in link, which
 * Loki's screens reach directly (src/lib/auth/shared/open-paths.ts).
 */
export const handlers = {
  GET: async (request: NextRequest) =>
    !sharedRuntimeEnabled()
      ? nextAuth.handlers.GET(request)
      : isOpenSharedPath(request.nextUrl.pathname)
        ? sharedAuth.GET(request)
        : compat.route.GET(request),
  POST: async (request: NextRequest) =>
    !sharedRuntimeEnabled()
      ? nextAuth.handlers.POST(request)
      : isOpenSharedPath(request.nextUrl.pathname)
        ? sharedAuth.POST(request)
        : compat.route.POST(request),
};
