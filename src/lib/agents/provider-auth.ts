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
  entry:
    | Pick<ProviderInventoryEntry, "installed" | "auth" | "expiresAt" | "authMode">
    | null
    | undefined,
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
  { id: "grok", label: "Grok", locked: true, lockedNote: "off, needs G's yes" },
  { id: "cursor", label: "Cursor", locked: true, lockedNote: "off, needs G's yes" },
];

export const GEMINI_API_KEY_REFUSAL = "API-key mode is refused; sign in with Google OAuth";
export const GEMINI_OFF_NOTE = "Needs G's OK to switch on";

export type PanelRowView = PanelRow & {
  /** A line under the row: why there is no button, or a warning. */
  note?: string;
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
    // Codex's button installs it first (user-local), so not_installed is fine.
    // Gemini is off PATH until G says so: no button, and API-key mode is refused.
    const geminiOff = row.id === "gemini" && status.state === "not_installed";
    const apiKey = row.id === "gemini" && /api-?key/i.test(entry?.authMode ?? "");
    const note = apiKey ? GEMINI_API_KEY_REFUSAL : geminiOff ? GEMINI_OFF_NOTE : undefined;
    return {
      ...row,
      ...(note ? { note } : {}),
      status,
      label_status: providerAuthLabel(status),
      warn: (row.id === "claude" && expiryWarning(status, now)) || apiKey,
      canSignIn:
        !row.locked &&
        !geminiOff &&
        !apiKey &&
        (row.id === "codex" || status.state !== "not_installed"),
    };
  });
}

/** What a sign-in runs. Never the vendor call in tests: see `loginPlan`. */
export type LoginPlan = {
  /** Run first, only if the binary is missing. User-local: no host-wide change, no PATH edit. */
  install?: string[];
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
        install: ["npm", "i", "-g", "@openai/codex", "--prefix", "~/.local"],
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
  const text = raw.replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "");
  const url = text.match(/https:\/\/[^\s"'<>)]+/)?.[0] ?? null;
  const code =
    text.match(/\b[A-Z0-9]{4}-[A-Z0-9]{4,5}\b/)?.[0] ??
    text.match(/code[:\s]+([A-Z0-9-]{6,12})\b/i)?.[1] ??
    null;
  return { code, url };
}
