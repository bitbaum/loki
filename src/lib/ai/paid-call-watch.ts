/**
 * The paid-call watch: the owner hears, by email, the moment the fleet spends
 * money on an AI call, and again when that grows by an order of magnitude.
 *
 * Why it exists. On 10-11 Nov 2026 a bulk job went through a "free" model
 * chain that held a billed Gemini key: about 145 000 translations and roughly
 * $640 before anyone knew. The usage log (ai-kit, one line per call, on the box)
 * already said `paid: true` on every one of them. Nothing read it. This reads it.
 *
 * What counts: a call that was SERVED, by a provider that bills per call, on
 * the platform's key (a reader's own key is their bill, not the owner's).
 *
 * When it speaks, and when it must not:
 *   - the first paid call of a kind (app, provider, model, feature) on a UTC
 *     day: one email;
 *   - again each time that kind's call count crosses 10, 100, 1 000 … so a
 *     first harmless call can never hide the 20 000th. That is exactly the
 *     failure that a "once per kind" rule would have repeated;
 *   - never more than MAX_EMAILS_PER_DAY a day: a runaway must not become a
 *     second incident in the inbox (20 unscheduled digest mails went out on
 *     2026-09-25). Past the cap it stays quiet and the daily count says so.
 *
 * Pure: no file, no network, no clock. The route reads the log, keeps the
 * state and sends the mail; every decision is here so a test can pin it.
 */
import { summariseUsage, type UsageEvent } from "@bitbaum/ai-kit";

export const MAX_EMAILS_PER_DAY = 12;
/** 10^5 = 100 000 calls: past this the level stops rising (and so does the mail). */
export const MAX_LEVEL = 5;

export interface PaidFinding {
  /** day|app|provider|model|feature: what "the same kind of call" means. */
  key: string;
  day: string;
  app: string;
  provider: string;
  model: string;
  feature: string;
  calls: number;
  /** Estimated dollars from logged tokens at the vendor's published price. */
  costUSD: number;
  /** Calls whose model has no listed price: counted, not guessed. */
  unpriced: number;
  firstAt: number;
  lastAt: number;
  /** 0 for 1-9 calls, 1 for 10-99, … capped at MAX_LEVEL. */
  level: number;
}

/** What the watch remembers between runs (one small file beside the log). */
export interface WatchState {
  /** key → the highest level already emailed. */
  notified: Record<string, number>;
  /** UTC day → emails sent that day. */
  emails: Record<string, number>;
}

export const emptyState = (): WatchState => ({ notified: {}, emails: {} });

export function levelOf(calls: number): number {
  return Math.min(MAX_LEVEL, Math.floor(Math.log10(Math.max(1, calls))));
}

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Served, platform-key calls from a billing provider, grouped by kind. */
export function paidFindings(events: readonly UsageEvent[]): PaidFinding[] {
  const groups = new Map<string, UsageEvent[]>();
  for (const e of events) {
    if (!e.paid || e.byok || e.outcome !== "served") continue;
    const key = [utcDay(e.t), e.app, e.provider, e.model, e.feature ?? ""].join("|");
    const list = groups.get(key);
    if (list) list.push(e);
    else groups.set(key, [e]);
  }
  return [...groups].map(([key, list]) => {
    const first = list[0]!;
    const total = summariseUsage(list).total;
    // A loop, not Math.min(...list): spreading a runaway day's calls throws
    // RangeError, and the watch would die on exactly the day it is for.
    let firstAt = first.t;
    let lastAt = first.t;
    for (const e of list) {
      if (e.t < firstAt) firstAt = e.t;
      if (e.t > lastAt) lastAt = e.t;
    }
    return {
      key,
      day: utcDay(first.t),
      app: first.app,
      provider: first.provider,
      model: first.model,
      feature: first.feature ?? "",
      calls: list.length,
      costUSD: total.costUSD,
      unpriced: total.unpriced,
      firstAt,
      lastAt,
      level: levelOf(list.length),
    };
  });
}

/** Kinds that have not been emailed yet, or have grown a level since they were. */
export function dueFindings(state: WatchState, findings: readonly PaidFinding[]): PaidFinding[] {
  return findings.filter((f) => {
    const seen = state.notified[f.key];
    return seen === undefined || f.level > seen;
  });
}

export const emailsSent = (state: WatchState, day: string): number => state.emails[day] ?? 0;

/** May another email go out today? */
export const mayEmail = (state: WatchState, day: string): boolean =>
  emailsSent(state, day) < MAX_EMAILS_PER_DAY;

/**
 * The state with these findings marked as told, and one more email counted.
 * Written BEFORE the mail is sent: if the state cannot be saved nothing is
 * sent, because a watch that cannot remember would repeat itself every run.
 */
export function afterNotifying(
  state: WatchState,
  due: readonly PaidFinding[],
  day: string,
): WatchState {
  const notified = { ...state.notified };
  for (const f of due) notified[f.key] = f.level;
  return { notified, emails: { ...state.emails, [day]: emailsSent(state, day) + 1 } };
}

/** Drop what is older than `keepDays` so the file stays small. */
export function pruned(state: WatchState, today: string, keepDays = 3): WatchState {
  const cutoff = utcDay(Date.parse(`${today}T00:00:00Z`) - keepDays * 86_400_000);
  const keep = (day: string) => day >= cutoff;
  return {
    notified: Object.fromEntries(
      Object.entries(state.notified).filter(([key]) => keep(key.slice(0, 10))),
    ),
    emails: Object.fromEntries(Object.entries(state.emails).filter(([day]) => keep(day))),
  };
}

/** A state file's text, or the empty state when it is absent or damaged. */
export function parseState(raw: string | null): WatchState {
  if (!raw) return emptyState();
  try {
    const v = JSON.parse(raw) as Partial<WatchState>;
    const num = (r: unknown) =>
      Object.fromEntries(
        Object.entries((r && typeof r === "object" ? r : {}) as Record<string, unknown>).filter(
          ([, n]) => typeof n === "number" && Number.isFinite(n),
        ),
      ) as Record<string, number>;
    return { notified: num(v.notified), emails: num(v.emails) };
  } catch {
    return emptyState();
  }
}

const dollars = (n: number) => (n < 0.005 ? "under $0.01" : `about $${n.toFixed(2)}`);
const clock = (ms: number) => new Date(ms).toISOString().slice(11, 16);

function line(f: PaidFinding): string {
  const what = f.feature ? `${f.app} / ${f.feature}` : f.app;
  const cost = f.unpriced > 0 && f.costUSD === 0 ? "price unknown" : dollars(f.costUSD);
  return `- ${what} → ${f.provider}/${f.model}: ${f.calls} call${f.calls === 1 ? "" : "s"} on ${f.day} (${clock(f.firstAt)}–${clock(f.lastAt)} UTC), ${cost}`;
}

/** The email: what spent money, how much, and how to stop it. Plain text. */
export function paidCallEmail(
  due: readonly PaidFinding[],
  sentToday: number,
): { subject: string; text: string } {
  const top = [...due].sort((a, b) => b.costUSD - a.costUSD || b.calls - a.calls)[0]!;
  const total = due.reduce((n, f) => n + f.costUSD, 0);
  const subject =
    due.length === 1
      ? `Paid AI call: ${top.app} → ${top.provider}/${top.model} (${top.calls} so far, ${dollars(top.costUSD)})`
      : `Paid AI calls: ${due.length} kinds, ${dollars(total)} so far`;
  const text = [
    "The fleet just spent money on AI. Nothing was approved by you for this.",
    "",
    ...due.map(line),
    "",
    "To stop it now: remove that provider's key from the app's env on the box",
    "(/opt/<app>/shared/.env) and restart the app. To see the vendor's own figure:",
    "its usage page (Google: aistudio.google.com/spend).",
    "",
    `This is email ${sentToday + 1} of at most ${MAX_EMAILS_PER_DAY} today. You hear again when a kind of call`,
    "grows tenfold (10, 100, 1 000 calls …), never for the same level twice.",
    "Figures are estimates from logged tokens at the vendor's published price.",
  ].join("\n");
  return { subject, text };
}

/** The email for a log the watch could not read: a blind watch is itself an alarm. */
export function blindEmail(why: string): { subject: string; text: string } {
  return {
    subject: "AI spend watch cannot read the usage log",
    text: [
      "The paid-call watch could not read the box's AI usage log, so it cannot tell",
      "you whether anything is spending money.",
      "",
      `Why: ${why}`,
      "",
      "Look at /opt/fleet/ai-usage on the box (the directory, today's .jsonl file),",
      "and at AI_USAGE_DIR in the apps' env. You hear this at most once a day.",
    ].join("\n"),
  };
}
