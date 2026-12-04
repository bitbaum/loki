/**
 * Provider sign-in panel — the pure half. Status words, the login plan per
 * provider, the failover order and the expiry warning. Nothing here reads a
 * credential file's contents into a response: the runner reports presence and
 * an expiry timestamp (provider-inventory.ts), and `providerAuth` turns that
 * into one of four words the panel and the later session index both reuse.
 */
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";

/** Session failover order — the one place. Grok and Cursor are never in it. */
export const FAILOVER_ORDER = ["claude", "codex", "gemini"] as const;

/** Warn on the panel (and the alert path) this many days before Claude's sign-in expires. */
export const CLAUDE_EXPIRY_WARN_DAYS = 3;

export type ProviderAuthState =
  | { state: "signed_in" }
  | { state: "signed_out" }
  | { state: "expires"; expiresAt: string }
  | { state: "not_installed" };

/** The one helper: signed_in | signed_out | expires <date> | not_installed. */
export function providerAuth(
  entry: Pick<ProviderInventoryEntry, "installed" | "auth" | "expiresAt"> | null | undefined,
): ProviderAuthState {
  if (!entry || !entry.installed) return { state: "not_installed" };
  if (entry.auth === "none") return { state: "signed_out" };
  if (entry.expiresAt) {
    const t = Date.parse(entry.expiresAt);
    if (Number.isFinite(t)) return { state: "expires", expiresAt: new Date(t).toISOString() };
  }
  return { state: "signed_in" };
}

/** Compact label for UI and logs: "expires 2026-12-08". */
export function providerAuthLabel(a: ProviderAuthState): string {
  switch (a.state) {
    case "expires":
      return `expires ${a.expiresAt.slice(0, 10)}`;
    case "signed_in":
      return "signed in";
    case "signed_out":
      return "signed out";
    default:
      return "not installed";
  }
}

/** True when an expiry is within `days` (or already past). */
export function expiryWarning(
  a: ProviderAuthState,
  now = Date.now(),
  days = CLAUDE_EXPIRY_WARN_DAYS,
): boolean {
  if (a.state !== "expires") return false;
  return Date.parse(a.expiresAt) - now <= days * 86_400_000;
}

export type PanelRow = {
  id: "claude" | "codex" | "gemini" | "grok" | "cursor";
  label: string;
  /** Locked rows have no button that starts anything. */
  locked: boolean;
  lockedNote?: string;
};

export const PANEL_ROWS: readonly PanelRow[] = [
  { id: "claude", label: "Claude", locked: false },
  { id: "codex", label: "Codex", locked: false },
  { id: "gemini", label: "Gemini", locked: false },
  { id: "grok", label: "Grok", locked: true, lockedNote: "Needs the owner's yes" },
  { id: "cursor", label: "Cursor", locked: true, lockedNote: "Needs the owner's yes" },
];

export type PanelRowView = PanelRow & {
  status: ProviderAuthState;
  label_status: string;
  warn: boolean;
  canSignIn: boolean;
};

/** Build the panel from a runner's inventory. Only words and a date leave. */
export function buildPanel(
  inventory: readonly ProviderInventoryEntry[] | null | undefined,
  now = Date.now(),
): PanelRowView[] {
  return PANEL_ROWS.map((row) => {
    const entry = inventory?.find((e) => e.id === row.id) ?? null;
    const status = providerAuth(entry);
    return {
      ...row,
      status,
      label_status: providerAuthLabel(status),
      warn: row.id === "claude" && expiryWarning(status, now),
      canSignIn: !row.locked && status.state !== "not_installed",
    };
  });
}

/** What a sign-in runs. Never the vendor call in tests: see `loginPlan`. */
export type LoginPlan = {
  argv: string[];
  /** Env names removed from the child so no API key can stand in for the login. */
  unsetEnv: string[];
};

export function loginPlan(id: string): LoginPlan | null {
  switch (id) {
    case "claude":
      return {
        argv: ["claude", "auth", "login"],
        unsetEnv: ["ANTHROPIC_API_KEY", "CLAUDE_CODE_OAUTH_TOKEN"],
      };
    case "codex":
      return {
        argv: ["codex", "login", "--device-auth"],
        unsetEnv: ["OPENAI_API_KEY", "CODEX_API_KEY"],
      };
    case "gemini":
      // Google OAuth through the CLI only; never the key, never a Cloud/Vertex project.
      return {
        argv: ["gemini"],
        unsetEnv: [
          "GEMINI_API_KEY",
          "GOOGLE_API_KEY",
          "GOOGLE_CLOUD_PROJECT",
          "GOOGLE_GENAI_USE_VERTEXAI",
        ],
      };
    default:
      return null; // grok, cursor and everything else: locked
  }
}

/**
 * From a login's raw output keep ONLY a device code and an https link, so G
 * can approve on a phone. Everything else (tokens, paths) is dropped.
 */
export function parseLoginOutput(raw: string): { code: string | null; url: string | null } {
  // eslint-disable-next-line no-control-regex
  const text = raw.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
  const url = text.match(/https:\/\/[^\s"'<>)]+/)?.[0] ?? null;
  const code =
    text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/)?.[0] ??
    text.match(/code[:\s]+([A-Z0-9-]{6,12})\b/i)?.[1] ??
    null;
  return { code, url };
}
