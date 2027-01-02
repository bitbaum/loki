/**
 * Plain words for one provider row in Settings → AI providers.
 *
 * The runner reports a `nextAction` meant for whoever administers the machine:
 * env var names, server paths, install commands and the provider's own error
 * output, ANSI colour codes included. Shown as the row's line, the owner read
 * "add OPENROUTER_API_KEY to Loki Cloud's env (/opt/loki/runner/.env)"
 * and "␛[91mError: ␛[0mInvalid API Key" with nothing they could act on.
 *
 * So the row's line is derived here from the measured FACTS (installed, signed
 * in, answered a test prompt), and the runner's text is kept, cleaned, for a
 * collapsed "Technical details" — still there for whoever fixes the machine.
 */
import type { ProviderInventoryEntry } from "./provider-inventory";
import { looksLikeAgentQuotaIssue } from "@/lib/agent-resolution";
import { quotaFromText } from "@/lib/quota-reading";
import { timeAgo } from "@/lib/dates";
import { formatReset } from "@/lib/tool-state-label";

export type ProviderFacts = Pick<
  ProviderInventoryEntry,
  "kind" | "installed" | "auth" | "probe" | "healthy" | "nextAction" | "version"
> & { quota?: string | null };

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

/** Strip terminal colour codes (and the visible ␛ some logs carry instead). */
export function stripAnsi(s: string): string {
  return s
    .replace(ANSI, "")
    .replace(/␛\[[0-9;]*[A-Za-z]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const SIGNED_OUT =
  /not (?:logged|signed) in|(?:log|sign) ?in (?:required|again)|(?:please|must) (?:log|sign) ?in|(?:oauth|authentication|credential|token).{0,30}(?:expired|invalid|rejected|failed)|unauthori[sz]ed|(?:manual )?authorization is required|set an auth method|\b401\b/i;
const KEY_REFUSED =
  /(?:invalid|rejected|refused).{0,20}(?:api.?key|credential)|(?:api.?key|credential).{0,20}(?:invalid|rejected|refused)/i;

export function explicitlySignedOut(detail: string): boolean {
  return SIGNED_OUT.test(detail);
}

/**
 * Not set up at all on this computer: no program, or no way to sign in. These
 * are facts, not faults, and they are folded behind "Show N more".
 */
export function isUnused(p: ProviderFacts): boolean {
  if (p.quota || p.healthy) return false;
  if (p.kind === "cli" && !p.installed) return true;
  return p.auth === "none" && !p.probe;
}

/** A used-up limit, with when it comes back where the tool said so (R101). */
function usedUp(detail: string, timeZone?: string): string {
  const reset = formatReset(quotaFromText(detail, "probe", Date.now()).resetsAt, timeZone);
  return reset
    ? `Used up for now. It comes back ${reset}.`
    : "Used up for now. Wait for the limit to reset.";
}

/** Who pays for what this AI tool uses there, by how it is signed in. */
export function whatPays(p: Pick<ProviderFacts, "auth">, channel: string): string | null {
  if (p.auth === "login") return "paid by your sign-in";
  if (p.auth === "key") return channel === "cloud" ? "paid by a key there" : "paid by your key";
  return null;
}

/** The row's one line: what is true, then what to do, without builder words.
 *  `where` is the machine's own name (lib/machine-name). */
export function providerPlainLine(
  p: ProviderFacts,
  channel: string,
  where: string,
  timeZone?: string,
  now: number = Date.now(),
): string {
  if (p.quota) return usedUp(p.quota, timeZone);
  if (p.healthy) {
    const at = p.probe?.ok ? Date.parse(p.probe.at) : NaN;
    const answered = Number.isFinite(at) ? `Last answered ${timeAgo(at, now)}` : null;
    return [answered, whatPays(p, channel)].filter(Boolean).join(" · ") || "Working";
  }
  if (p.kind === "cli" && !p.installed) return `Not set up on ${where}`;
  if (p.probe && !p.probe.ok) {
    const detail = stripAnsi(p.probe.detail);
    if (looksLikeAgentQuotaIssue(detail)) return usedUp(detail, timeZone);
    if (KEY_REFUSED.test(detail)) return "Its key was refused";
    if (explicitlySignedOut(detail)) {
      return channel === "cloud"
        ? `Signed out on ${where}`
        : `Signed out. Open it once on ${where} to sign in again.`;
    }
    return "Did not answer when Loki tried it";
  }
  if (p.auth === "none") return `Sign-in status is unknown on ${where}. Open the AI tool to check.`;
  return "Not tried yet";
}

/** The runner's own instruction, cleaned, for "Technical details" — or null. */
export function providerTechnicalDetail(p: ProviderFacts): string | null {
  const raw = p.nextAction ?? (p.probe && !p.probe.ok ? p.probe.detail : null);
  if (!raw) return null;
  const clean = stripAnsi(raw);
  return clean || null;
}

/** A runner that has not reported for this long is shown as out of date. */
export const RUNNER_STALE_MS = 60 * 60 * 1000;

export function isRunnerStale(observedAt: string, now: number = Date.now()): boolean {
  const t = new Date(observedAt).getTime();
  return !Number.isFinite(t) || now - t > RUNNER_STALE_MS;
}
