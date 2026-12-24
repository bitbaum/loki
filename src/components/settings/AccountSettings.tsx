"use client";

import type { SignInMethods } from "@bitbaum/accountkit/auth";
import { LokiAccountPanel } from "@/components/auth/AccountKitAuth";
import { sharedAuthClient } from "@/lib/auth/shared/client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn, signOut } from "next-auth/react";
import { Loader2, GitBranch, X as XIcon, Globe, Trash2, Cat } from "lucide-react";
import { patchJson, postJson, deleteJson } from "@/lib/api/fetch";
import { Modal } from "@/components/ui/modal";
import { useFetch } from "@/hooks/use-fetch";
import { TOAST_MEDIUM_MS } from "@/lib/constants/timings";
import { orgTokenHealthWords, type OrgTokenHealth } from "@/lib/github-org-token-words";

type ConnectedAccount = {
  provider: string;
  providerAccountId: string;
  /** Linked, but the provider has refused the stored token. */
  needsReconnect?: boolean;
  /** "acts" = Loki holds a capability token and works through it.
   *  "sign-in" = it only ever proved who you are. The distinction is the
   *  whole point: a dead sign-in link costs nothing, a dead capability link
   *  silently breaks features. */
  capability?: "acts" | "sign-in";
  /** The granted OAuth scope, shown so the row can say what it actually permits
   *  rather than asking the operator to trust the word "Connected". */
  scope?: string | null;
};

const PROVIDER_META: Record<string, { label: string; icon: React.ElementType }> = {
  github: { label: "GitHub", icon: GitBranch },
  google: { label: "Google", icon: Globe },
  twitter: { label: "Twitter/X", icon: XIcon },
  orangecat: { label: "OrangeCat", icon: Cat },
};

function ConnectedAccountsSection({
  hasPassword,
  orangecatEnabled,
  signInElsewhere = false,
}: {
  hasPassword: boolean;
  orangecatEnabled: boolean;
  /** AccountKit's panel lists the ways to sign in, so this list keeps only the
   *  links Loki ACTS through. Showing "Google · Sign-in only" here as well
   *  put the same fact on the screen twice, and the two copies disagreed. */
  signInElsewhere?: boolean;
}) {
  const { data, refetch } = useFetch<{
    accounts: ConnectedAccount[];
    serverGithubToken?: OrgTokenHealth | null;
  }>("/api/me/connected-accounts");
  const [disconnecting, setDisconnecting] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allAccounts = data?.accounts ?? [];
  const connectedAccounts = signInElsewhere
    ? allAccounts.filter((a) => a.capability !== "sign-in")
    : allAccounts;
  // Bridge Part A settings-connect: existing FC users link their OrangeCat
  // identity here (the sign-in button only covers the login page). The OIDC
  // round-trip carries the capability scopes, so a successful link also
  // unlocks Publish to OrangeCat — no separate API-key step.
  const showOrangeCatConnect =
    orangecatEnabled && !allAccounts.some((a) => a.provider === "orangecat");

  /** Re-run the consent round-trip for whichever provider is broken. It was
   *  hardwired to OrangeCat, so a GitHub row — now health-checked, because it
   *  carries `repo` scope — would have offered a button that signed you into
   *  the wrong provider. */
  const reconnect = async (provider: string) => {
    setConnecting(true);
    setError(null);
    await signIn(provider, { callbackUrl: "/settings#account" });
  };

  const connectOrangeCat = async () => {
    setConnecting(true);
    setError(null);
    // The orangecat provider deliberately has NO allowDangerousEmailAccountLinking
    // (actor sub, not email, is the identity boundary — see src/auth.ts). From a
    // live session Auth.js links the OC account to THIS user regardless of email;
    // from the sign-in page an email collision yields OAuthAccountNotLinked instead.
    await signIn("orangecat", { callbackUrl: "/settings#account" });
  };

  const disconnect = async (provider: string) => {
    setDisconnecting(provider);
    setError(null);
    try {
      const res = await deleteJson(`/api/me/connected-accounts/${provider}`);
      if (!res.ok) {
        const d = (await res.json()) as { error?: string };
        setError(d.error ?? "Failed to disconnect");
        return;
      }
      refetch();
    } catch {
      setError("No connection. Try again.");
    } finally {
      setDisconnecting(null);
    }
  };

  if (!data) return <div className="h-8 w-40 animate-pulse rounded bg-border-default" />;

  return (
    <div className="space-y-2">
      {connectedAccounts.length === 0 && !showOrangeCatConnect && (
        <p className="text-sm text-text-muted">
          {signInElsewhere ? "Nothing connected yet." : "No accounts connected."}
        </p>
      )}
      {connectedAccounts.map(({ provider, needsReconnect, capability, scope }) => {
        const meta = PROVIDER_META[provider] ?? { label: provider, icon: Globe };
        const Icon = meta.icon;
        const isOnly = allAccounts.length === 1 && !hasPassword;
        return (
          <div
            key={provider}
            className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5"
          >
            <Icon className="h-4 w-4 shrink-0 text-text-secondary" />
            <span className="flex-1 text-sm text-text-primary">{meta.label}</span>
            {/* Linked is not working. When the provider has refused the stored
                token, the row says so and offers the ONE action that fixes it
                — re-running the same consent round-trip. Before this, a broken
                OrangeCat link read "Connected" in green and offered only
                Disconnect, which is a dead end wearing a healthy label. */}
            {needsReconnect ? (
              <>
                <span className="text-xs text-status-warning">Needs reconnecting</span>
                <button
                  onClick={() => reconnect(provider)}
                  disabled={connecting}
                  className="ui-btn-xs ml-2"
                >
                  {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Reconnect"}
                </button>
              </>
            ) : capability === "sign-in" ? (
              /* Not "Connected". Google's scopes are openid/userinfo only, so
                 it proved who you are once and grants Loki nothing it can act
                 with. Calling that a live connection is how a token three
                 months expired sat here in green. */
              <span className="text-xs text-text-muted" title={scope ?? undefined}>
                Sign-in only
              </span>
            ) : (
              <span className="text-xs text-status-positive" title={scope ?? undefined}>
                Connected
              </span>
            )}
            <button
              onClick={() => disconnect(provider)}
              disabled={!!disconnecting || isOnly}
              title={
                isOnly
                  ? "Set a password before disconnecting your only sign-in method"
                  : `Disconnect ${meta.label}`
              }
              className="ui-icon-action-danger ml-2 disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={`Disconnect ${meta.label}`}
            >
              {disconnecting === provider ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Trash2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        );
      })}
      {showOrangeCatConnect && (
        <div className="flex items-center gap-3 rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5">
          <Cat className="h-4 w-4 shrink-0 text-text-secondary" />
          <span className="flex-1 text-sm text-text-primary">OrangeCat</span>
          <button onClick={connectOrangeCat} disabled={connecting} className="ui-btn-xs">
            {connecting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Connect"}
          </button>
        </div>
      )}
      {data.serverGithubToken && <ServerGithubTokenRow health={data.serverGithubToken} />}
      {error && <p className="ui-error-xs">{error}</p>}
    </div>
  );
}

/** The server's GitHub token: what coding sessions push with. State only, never the value. */
function ServerGithubTokenRow({ health }: { health: OrgTokenHealth }) {
  const words = orgTokenHealthWords(health, (iso) =>
    new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }),
  );
  const tone =
    health.state === "works"
      ? "text-status-positive"
      : health.state === "refused"
        ? "text-status-warning"
        : "text-text-muted";
  return (
    <div className="rounded-lg border border-border-subtle bg-surface-base px-3 py-2.5">
      <div className="flex items-center gap-3">
        <GitBranch className="h-4 w-4 shrink-0 text-text-secondary" />
        <span className="flex-1 text-sm text-text-primary">Server GitHub token</span>
        <span className={`text-xs ${tone}`}>{words.label}</span>
      </div>
      {words.sentence && <p className="mt-1.5 text-xs text-status-warning">{words.sentence}</p>}
    </div>
  );
}

/**
 * Lets an OAuth-only user (no password yet) set an initial password, so they
 * gain a second, provider-independent sign-in method and can safely disconnect
 * their only OAuth provider. Without this the Connected-accounts disconnect
 * button is permanently disabled with no escape — a dead end.
 */
function SetInitialPasswordSection() {
  const router = useRouter();
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const mismatch = confirmPwd.length > 0 && newPwd !== confirmPwd;
  const canSave = newPwd.length > 0 && newPwd === confirmPwd;

  const setInitialPassword = async () => {
    setSaving(true);
    setError("");
    try {
      const res = await postJson("/api/me/password", { newPassword: newPwd });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? "Failed to set password");
      }
      // Re-render the server component so hasPassword flips to true and this
      // block is replaced by the regular change-password form.
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-t border-border-subtle pt-4 space-y-3">
      <h3 className="text-sm font-medium text-text-primary">Set a password</h3>
      <p className="text-xs text-text-muted">
        Add a password so you can sign in without an external sign-in service — required before you
        can disconnect your only connected account.
      </p>
      <div className="space-y-2">
        <div className="space-y-1.5">
          <label className="ui-kicker">New password</label>
          <input
            type="password"
            value={newPwd}
            onChange={(e) => {
              setNewPwd(e.target.value);
              setError("");
            }}
            autoComplete="new-password"
            className="ui-input"
          />
        </div>
        <div className="space-y-1.5">
          <label className="ui-kicker">Confirm password</label>
          <input
            type="password"
            value={confirmPwd}
            onChange={(e) => {
              setConfirmPwd(e.target.value);
              setError("");
            }}
            autoComplete="new-password"
            className={`ui-input ${mismatch ? "border-status-negative/50" : ""}`}
            placeholder="Repeat password"
          />
          {mismatch && <p className="ui-error-xs">Passwords don&apos;t match</p>}
        </div>
      </div>
      {error && <p className="ui-error">{error}</p>}
      <button
        onClick={setInitialPassword}
        disabled={saving || !canSave}
        className="ui-btn-secondary"
      >
        {saving && <Loader2 className="ui-spinner" />}
        Set password
      </button>
    </div>
  );
}

/** AccountKit runtime: what its account panel needs (null on Auth.js). */
export type AccountSecurity = {
  methods: SignInMethods;
  twoFactorEnabled: boolean;
  emailVerified: boolean;
  role: string;
  /** Provider ids of this person's ways in ("credential", "orangecat", "github", …). */
  linked: string[];
};

type Props = {
  user: { email: string | null; hasPassword: boolean; name?: string };
  security?: AccountSecurity | null;
  /** Whether the OrangeCat OIDC provider is mounted (env-gated, server-derived). */
  orangecatEnabled: boolean;
};

export function AccountSettings({ user, orangecatEnabled, security = null }: Props) {
  const [currentPwd, setCurrentPwd] = useState("");
  const [newPwd, setNewPwd] = useState("");
  const [confirmPwd, setConfirmPwd] = useState("");
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState("");
  const [pwdSaved, setPwdSaved] = useState(false);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  const handleDeleteAccount = async () => {
    setDeleting(true);
    setDeleteError("");
    try {
      const res = await deleteJson("/api/me", { confirm: deleteConfirm.trim() });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(j?.error ?? `Delete failed (${res.status})`);
      }
      // Deletion is scheduled — end this session and land on the homepage.
      await signOut({ callbackUrl: "/" });
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Delete failed");
      setDeleting(false);
    }
  };

  const pwdMismatch = confirmPwd.length > 0 && newPwd !== confirmPwd;
  const canSavePwd = !!currentPwd && newPwd.length > 0 && newPwd === confirmPwd;

  const savePassword = async () => {
    setPwdSaving(true);
    setPwdError("");
    setPwdSaved(false);
    try {
      if (security) {
        // AccountKit holds the credential: its own change, which keeps this
        // session and ends the others.
        const { error } = await sharedAuthClient.changePassword({
          currentPassword: currentPwd,
          newPassword: newPwd,
          revokeOtherSessions: true,
        });
        if (error) throw new Error(error.message ?? "Failed to change password");
      } else {
        const res = await patchJson("/api/me/password", {
          currentPassword: currentPwd,
          newPassword: newPwd,
        });
        if (!res.ok) {
          const data = (await res.json()) as { error?: string };
          throw new Error(data.error ?? "Failed to change password");
        }
      }
      setPwdSaved(true);
      setCurrentPwd("");
      setNewPwd("");
      setConfirmPwd("");
      setTimeout(() => setPwdSaved(false), TOAST_MEDIUM_MS);
    } catch (e) {
      setPwdError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setPwdSaving(false);
    }
  };

  return (
    <section className="ui-settings-section">
      {/* Email.

          "Read-only" was the entire explanation, which is a dead end wearing a
          status badge: true, but it tells you neither why nor what to do. There
          is genuinely no way to change it — nothing in the codebase writes
          users.email, the only write to that table is emailVerified — so the
          honest move is to say where it came from and what the alternative is,
          not to leave the operator wondering whether they missed a button. */}
      <div className="space-y-1.5">
        <label className="ui-kicker">Email address</label>
        <div className="flex items-center gap-2 rounded-lg border border-border-default bg-surface-raised px-3 py-2.5">
          <span className="flex-1 text-sm text-text-secondary">{user.email ?? "No email set"}</span>
          <span className="text-xs text-text-muted">Cannot be changed</span>
        </div>
        <p className="text-xs text-text-muted">
          This is the address from the account you first signed in with. Loki has no way to change
          it — the only route to a different address is a new account. Sign-in links below are
          separate: adding one does not move your email.
        </p>
      </div>

      {/* Connected OAuth accounts. On AccountKit the panel below owns the ways
          to sign in; this keeps only what Loki works through on your behalf. */}
      <div className="space-y-2">
        <label className="ui-kicker">
          {security ? "Accounts Loki works through" : "Connected accounts"}
        </label>
        {security && (
          <p className="text-xs text-text-muted">
            Loki uses these to reach your code and to publish for you. How you sign in is further
            down, under Ways to sign in.
          </p>
        )}
        <ConnectedAccountsSection
          hasPassword={user.hasPassword}
          orangecatEnabled={orangecatEnabled}
          signInElsewhere={!!security}
        />
      </div>

      {/* Set initial password (OAuth-only accounts with no password yet) */}
      {!user.hasPassword && <SetInitialPasswordSection />}

      {/* Password */}
      {user.hasPassword && (
        <div className="border-t border-border-subtle pt-4 space-y-3">
          <h3 className="text-sm font-medium text-text-primary">Change password</h3>
          <div className="space-y-2">
            <div className="space-y-1.5">
              <label className="ui-kicker">Current password</label>
              <input
                type="password"
                value={currentPwd}
                onChange={(e) => {
                  setCurrentPwd(e.target.value);
                  setPwdError("");
                }}
                autoComplete="current-password"
                className="ui-input"
                placeholder="Your current password"
              />
            </div>
            <div className="space-y-1.5">
              <label className="ui-kicker">New password</label>
              <input
                type="password"
                value={newPwd}
                onChange={(e) => {
                  setNewPwd(e.target.value);
                  setPwdError("");
                }}
                autoComplete="new-password"
                className="ui-input"
              />
            </div>
            <div className="space-y-1.5">
              <label className="ui-kicker">Confirm new password</label>
              <input
                type="password"
                value={confirmPwd}
                onChange={(e) => {
                  setConfirmPwd(e.target.value);
                  setPwdError("");
                }}
                autoComplete="new-password"
                className={`ui-input ${pwdMismatch ? "border-status-negative/50" : ""}`}
                placeholder="Repeat new password"
              />
              {pwdMismatch && <p className="ui-error-xs">Passwords don&apos;t match</p>}
            </div>
          </div>
          {pwdError && <p className="ui-error">{pwdError}</p>}
          {pwdSaved && <p className="text-sm text-status-positive">Password updated.</p>}
          <button
            onClick={savePassword}
            disabled={pwdSaving || !canSavePwd}
            className="ui-btn-secondary"
          >
            {pwdSaving && <Loader2 className="ui-spinner" />}
            Update password
          </button>
        </div>
      )}

      {/* AccountKit's account panel, as on every fleet app: ways to sign in,
          passkeys, the second factor, and leaving. Deleting stays Loki's own
          (DELETE /api/me, every table), offered in the panel's own place. */}
      {security && (
        <LokiAccountPanel
          methods={security.methods}
          user={{
            name: user.name ?? "",
            email: user.email,
            emailVerified: security.emailVerified,
            role: security.role,
            twoFactorEnabled: security.twoFactorEnabled,
          }}
          linked={security.linked}
          deletion={
            <button
              type="button"
              onClick={() => setDeleteOpen(true)}
              className="ui-auth-secondary-btn text-status-negative"
            >
              Delete account
            </button>
          }
        />
      )}

      {/* Danger zone (Auth.js only; on AccountKit it is in the panel above) */}
      {!security && (
        <div className="border-t border-border-subtle pt-4">
          <h3 className="text-sm font-medium text-status-negative/80 mb-2">Danger zone</h3>
          <p className="text-xs text-text-muted mb-3">
            Delete your account and everything it owns — projects, runs, memory, feedback, chat
            history. You are signed out at once and it is deleted after 30 days; signing in before
            then keeps it.
          </p>
          <button
            onClick={() => setDeleteOpen(true)}
            className="text-xs text-status-negative border border-status-negative/40 rounded-lg px-3 py-1.5 hover:bg-status-negative/10"
          >
            Delete account
          </button>
        </div>
      )}

      {deleteOpen && (
        <Modal onClose={() => !deleting && setDeleteOpen(false)} disableClose={deleting}>
          <h3 className="text-base font-semibold text-status-negative">Delete account</h3>
          <p className="text-sm text-text-secondary">
            You will be signed out everywhere at once and Loki Desktop disconnected. After 30 days
            your account and everything it owns is deleted for good. Sign in again before then and
            nothing is lost. Type{" "}
            <span className="font-mono text-text-primary">{user.email ?? "your email"}</span> to
            confirm.
          </p>
          <input
            type="text"
            value={deleteConfirm}
            onChange={(e) => setDeleteConfirm(e.target.value)}
            placeholder={user.email ?? "you@example.com"}
            className="ui-input w-full"
            autoComplete="off"
          />
          {deleteError && <p className="text-xs text-status-negative">{deleteError}</p>}
          <div className="flex justify-end gap-2">
            <button
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
              className="ui-btn-secondary"
            >
              Cancel
            </button>
            <button
              onClick={handleDeleteAccount}
              disabled={
                deleting || deleteConfirm.trim().toLowerCase() !== (user.email ?? "").toLowerCase()
              }
              className="ui-btn-danger"
            >
              {deleting && <Loader2 className="ui-spinner" />}
              Delete my account
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
