/**
 * Provider sign-in panel — the pure half. Status words, the login plan per
 * provider, the failover order and the expiry warning. Nothing here reads a
 * credential file's contents into a response: the runner reports presence and
 * an expiry timestamp (provider-inventory.ts), and `providerAuth` turns that
 * into one of five words the panel and the session index both reuse.
 */
import type { ProviderInventoryEntry } from "@/lib/agents/provider-inventory";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import { explicitlySignedOut } from "./provider-words";
import { sessionToolLabel, sessionToolSpecs } from "./provider-specs";
import { SWITCHABLE_AI_TOOLS } from "@/config/machines";
import { aiToolsFromSettings } from "@/lib/machines/ai-tools-rules";

/** Session failover order — the one place. Grok and Cursor are never in it. */
export const FAILOVER_ORDER = ["claude", "codex", "gemini"] as const;

/** Warn on the panel (and the alert path) this many days before Claude's sign-in expires. */
export const CLAUDE_EXPIRY_WARN_DAYS = 3;

export type ProviderAuthState =
  | { state: "signed_in" }
  | { state: "signed_out" }
  | { state: "expires"; expiresAt: string }
  | { state: "not_installed" }
  | { state: "unknown" }
  | { state: "quota" }
  | { state: "error" }
  /** On the machine but switched off on purpose; switching it on is the owner's call. */
  | { state: "off" };

/** The one helper: signed_in | signed_out | expires <date> | not_installed | off. */
/**
 * When a sign-in really ends, in the CLI's own words from its last test
 * ("this sign-in ends between 2026-12-11 and 2026-12-14"): the earliest date.
 */
export function statedSignInEnd(detail: string | null | undefined): string | null {
  const m = detail?.match(/ends between (\d{4}-\d{2}-\d{2})/);
  return m ? new Date(`${m[1]}T00:00:00Z`).toISOString() : null;
}

export function providerAuth(
  entry:
    | (Pick<
        ProviderInventoryEntry,
        "installed" | "auth" | "expiresAt" | "authMode" | "disabled"
      > & {
        probe?: ProviderInventoryEntry["probe"];
      })
    | null
    | undefined,
): ProviderAuthState {
  // Parked aside (`gemini.disabled-…`) is not "not installed": it is there.
  if (entry?.disabled && !entry.installed) return { state: "off" };
  if (!entry) return { state: "unknown" };
  if (!entry.installed) return { state: "not_installed" };
  if (entry.probe && !entry.probe.ok) {
    if (looksLikeAgentQuotaIssue(entry.probe.detail)) return { state: "quota" };
    if (explicitlySignedOut(entry.probe.detail)) return { state: "signed_out" };
    return { state: "error" };
  }
  if (entry.auth === "none" && !entry.probe?.ok) return { state: "unknown" };
  // Only the end the CLI states. `expiresAt` from the credential file is the
  // access token's, hours long and renewed by the CLI itself: read as the
  // sign-in's end, every Claude and Gemini sign-in said "expires today" and
  // asked to sign in again (Machines walk, 7 Dec 2026).
  const stated = statedSignInEnd(entry.probe?.detail);
  if (stated) return { state: "expires", expiresAt: stated };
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
    case "off":
      return "off";
    case "quota":
      return "limit reached";
    case "error":
      return "check failed";
    case "unknown":
      return "not checked";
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
  id: string;
  label: string;
  /** Locked rows have no button that starts anything. */
  locked: boolean;
  lockedNote?: string;
};

/** Why an "off" row has no button. Said the same for every provider, and
 *  never with a person's name in it. */
export const NEEDS_OWNER_APPROVAL = "needs owner approval";

/** A tool a person may switch on themselves: where. */
export const TURN_ON_IN_MACHINES = "turn it on in Compute";

const OFF_UNTIL_CHOSEN = new Set(
  sessionToolSpecs()
    .filter((p) => p.accountSwitch)
    .map((p) => p.id),
);

/** Every session tool the inventory knows, Grok last. */
export const PANEL_ROWS: readonly PanelRow[] = sessionToolSpecs().map((spec) => ({
  id: spec.id,
  label: sessionToolLabel(spec),
  locked: OFF_UNTIL_CHOSEN.has(spec.id),
  ...(OFF_UNTIL_CHOSEN.has(spec.id) ? { lockedNote: NEEDS_OWNER_APPROVAL } : {}),
}));

/** How a person signs Gemini in: no button, its own screen. */
export const GEMINI_SIGN_IN =
  "Open the Home terminal there, pick Gemini and choose Sign in with Google.";

export const GEMINI_API_KEY_REFUSAL = "API-key mode is refused; sign in with Google OAuth";

export type PanelTone = "positive" | "warning" | "neutral";

export type PanelRowView = PanelRow & {
  /** A line beside the status: why there is no button, or a warning. */
  note?: string;
  status: ProviderAuthState;
  /** The one status word the row's chip shows: "signed in", "off", … */
  label_status: string;
  tone: PanelTone;
  warn: boolean;
  /** True only when pressing Sign in would change something. */
  canSignIn: boolean;
  /** What the button says, when there is one. */
  action?: "Sign in" | "Sign in again";
};

/** Build the panel from a runner's inventory. Only words and a date leave.
 *  `turnedOn`: the locked rows this account has switched on (lib/machines/
 *  ai-tools) — a locked row is off only until its person chooses it. */
export function buildPanel(
  inventory: readonly ProviderInventoryEntry[] | null | undefined,
  now = Date.now(),
  turnedOn: readonly string[] = aiToolsFromSettings({}),
): PanelRowView[] {
  const on = new Set(turnedOn);
  return PANEL_ROWS.map((panelRow) => {
    const switchable = (SWITCHABLE_AI_TOOLS as readonly string[]).includes(panelRow.id);
    const locked = switchable && !on.has(panelRow.id);
    const row = locked
      ? { ...panelRow, locked: true, lockedNote: TURN_ON_IN_MACHINES }
      : { ...panelRow, locked: false };
    const entry = inventory?.find((e) => e.id === row.id) ?? null;
    // A locked provider is off whatever the machine has: nothing starts it.
    const status: ProviderAuthState = row.locked ? { state: "off" } : providerAuth(entry);
    const off = status.state === "off";
    // Gemini that is not on the machine at all has no button either: putting
    // it there is the same decision as switching it on.
    const geminiAbsent = row.id === "gemini" && status.state === "not_installed";
    const apiKey = row.id === "gemini" && !off && /api-?key/i.test(entry?.authMode ?? "");
    const expiring = row.id === "claude" && expiryWarning(status, now);
    const note = apiKey
      ? GEMINI_API_KEY_REFUSAL
      : row.locked
        ? TURN_ON_IN_MACHINES
        : off || geminiAbsent
          ? NEEDS_OWNER_APPROVAL
          : expiring
            ? "sign in again soon"
            : undefined;
    // A button only where it does something: signed out, about to expire, or
    // Codex not yet installed (its sign-in installs it first, user-local).
    // "Claude signed in" beside a Sign in button asked for a sign-in that
    // had already happened.
    // …and only for a tool whose sign-in Loki can run (Grok signs in
    // on the machine itself, even once a person turns it on).
    const canSignIn =
      !row.locked &&
      loginPlan(row.id) !== null &&
      !off &&
      !geminiAbsent &&
      !apiKey &&
      (status.state === "signed_out" ||
        expiring ||
        (row.id === "codex" && status.state === "not_installed"));
    const signedIn = status.state === "signed_in" || status.state === "expires";
    return {
      ...row,
      ...(note ? { note } : {}),
      status,
      label_status: providerAuthLabel(status),
      tone: expiring || apiKey ? "warning" : signedIn ? "positive" : "neutral",
      warn: expiring || apiKey,
      canSignIn,
      ...(canSignIn
        ? { action: expiring ? ("Sign in again" as const) : ("Sign in" as const) }
        : {}),
    };
  });
}

/**
 * The panel as one line, for the chip it collapses to: who is signed in, and
 * the one thing that needs attention when there is one.
 */
export function panelSummary(rows: readonly PanelRowView[]): { label: string; tone: PanelTone } {
  const signedIn = rows.filter(
    (r) => r.status.state === "signed_in" || r.status.state === "expires",
  );
  const warning = rows.find((r) => r.warn);
  const names = signedIn.map((r) => r.label).join(", ");
  const base = names ? `${names} signed in` : "AI tool sign-in not confirmed";
  if (warning) return { label: `${base} · ${warning.label}: ${warning.note}`, tone: "warning" };
  return { label: base, tone: names ? "positive" : "warning" };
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
      // Gemini CLI takes its approval code back in its own screen and refuses a
      // sign-in with no terminal, so Loki has no button for it (GEMINI_SIGN_IN).
      return null;
    case "cursor":
      // Prints a link to approve anywhere. Asked for only where the account
      // turned Cursor on (the login route checks).
      return { argv: ["cursor-agent", "login"], unsetEnv: ["CURSOR_API_KEY"] };
    default:
      return null; // grok and everything else: locked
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
