/**
 * A builder's "shell started / ended" report (POST /api/shell/event): which
 * reports are taken, and what is stored from them.
 *
 * The report is informational (the web side's own open and close rows are the
 * authoritative ones), and it arrives with a bearer token, so it is only taken
 * for a shell this account really opened: the tab must have an `open` row
 * written by the session-gated open route in the last twelve hours, must not
 * have ended yet, and gets one `started` and one `ended` at most. Host and
 * user are stored only when they look like a host and a user name.
 *
 * This narrows what a report can add to the trail. It does not make the trail
 * tamper-proof: the rows live in the app's own database.
 *
 * Request-free: the decision and the handler take everything they need as
 * arguments, so they run in a test without a server or a database.
 */
import type { ShellAuditInput } from "@/db/queries/shell-audit-events";
import { isShellTab } from "@/lib/shell-session";

/** A report is taken only this long after the shell was opened. */
export const SHELL_EVENT_OPEN_WINDOW_MS = 12 * 60 * 60 * 1000;

/** Reports per account: a few shells start and end; a loop does not. */
export const SHELL_EVENT_LIMIT = { limit: 30, windowMs: 60 * 1000 } as const;

const NAME_RE = /^[A-Za-z0-9._-]{1,60}$/;
const EXIT_CODE_MIN = -255;
const EXIT_CODE_MAX = 65535;

/** An audit row already on the trail for this account. */
export type PriorShellEvent = { event: string; tab: string | null; at: Date | number };

export type ShellEventBody = {
  tab: string;
  event: "started" | "ended";
  channel: "cloud" | "local";
  host?: string | null;
  user?: string | null;
  exitCode?: number | null;
};

export type ShellEventDetail = {
  source: "builder";
  host: string | null;
  user: string | null;
  exitCode: number | null;
};

function cleanName(value: unknown): string | null {
  return typeof value === "string" && NAME_RE.test(value) ? value : null;
}

function cleanExitCode(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(EXIT_CODE_MAX, Math.max(EXIT_CODE_MIN, Math.trunc(value)));
}

/**
 * Pure: whether a report is taken, and the detail to store when it is.
 * `prior` is the account's rows; only the ones for the report's tab count.
 */
export function acceptShellEvent(
  prior: readonly PriorShellEvent[],
  body: ShellEventBody,
  now: number,
): { ok: true; detail: ShellEventDetail } | { ok: false } {
  if (!isShellTab(body.tab)) return { ok: false };
  if (body.event !== "started" && body.event !== "ended") return { ok: false };
  const rows = prior.filter((p) => p.tab === body.tab);
  const openedAt = rows
    .filter((p) => p.event === "open")
    .map((p) => (typeof p.at === "number" ? p.at : p.at.getTime()))
    .filter((at) => Number.isFinite(at));
  if (openedAt.length === 0) return { ok: false };
  const age = now - Math.max(...openedAt);
  if (age < 0 || age > SHELL_EVENT_OPEN_WINDOW_MS) return { ok: false };
  // Once ended, nothing more; and each of the two is reported once.
  if (rows.some((p) => p.event === "ended")) return { ok: false };
  if (body.event === "started" && rows.some((p) => p.event === "started")) return { ok: false };
  return {
    ok: true,
    detail: {
      source: "builder",
      host: cleanName(body.host),
      user: cleanName(body.user),
      exitCode: cleanExitCode(body.exitCode),
    },
  };
}

export type ShellEventDeps = {
  /** The per-account rate limit: false = over it. */
  allow: (userId: string) => boolean;
  /** The account's audit rows for one tab. */
  listPrior: (userId: string, tab: string) => Promise<PriorShellEvent[]>;
  record: (input: ShellAuditInput) => Promise<void>;
  now?: () => number;
};

export type ShellEventResult = { status: number; json: Record<string, unknown> };

/** The route's logic, with its database and limiter handed in. */
export async function handleShellEvent(args: {
  userId: string;
  body: ShellEventBody;
  deps: ShellEventDeps;
}): Promise<ShellEventResult> {
  const { userId, body, deps } = args;
  if (!deps.allow(userId)) return { status: 429, json: { error: "Too many requests" } };
  if (!isShellTab(body.tab)) return { status: 400, json: { error: "Not a shell." } };
  const prior = await deps.listPrior(userId, body.tab);
  const verdict = acceptShellEvent(prior, body, (deps.now ?? Date.now)());
  if (!verdict.ok) return { status: 404, json: { error: "Not found" } };
  await deps.record({
    userId,
    event: body.event,
    channel: body.channel,
    tab: body.tab,
    detail: verdict.detail,
  });
  return { status: 200, json: { ok: true } };
}
