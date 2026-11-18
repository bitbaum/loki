// Cron target — did the fleet just spend money on an AI call?
//
// Reads the box's AI usage log (ai-kit: one line per call, /opt/fleet/ai-usage),
// and emails the owner the first time a kind of call was PAID, and again each
// time it grows tenfold. All decisions live in lib/ai/paid-call-watch.ts; this
// file reads the log, keeps the little state file and sends the mail.
//
// Why: on 10-11 Nov 2026 ~145 000 paid Gemini calls (~$640) went through a
// "free" chain, every one logged `paid: true`, and nothing read the log.
//
// Order matters: the state is written BEFORE the mail is sent. A watch that
// cannot remember what it told you would repeat itself every five minutes, so
// when the state cannot be saved it sends nothing and says so in the log.
//
// A run that found something to tell you and could not tell you FAILS (HTTP
// 5xx), so the systemd unit goes red and pages like the other jobs. A 200 with
// ok:false would leave the timer green while the owner heard nothing.
//
// Never verify this by calling the route against the live log with the cron
// secret and a real paid call in it: it sends the mail. The test proves the
// decisions; scripts/test/paid-call-watch.ts.
//
// Schedule: every 5 min (systemd timer, scripts/install-hetzner-crons.sh).

import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { isMailConfigured, sendMail } from "@bitbaum/mail-kit";
import { readUsageDay, usageDir, type UsageEvent } from "@bitbaum/ai-kit";
import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { logDebug } from "@/db/queries/debug-logs";
import { getDefaultUser } from "@/db/queries/users";
import { senderFrom } from "@/lib/email";
import {
  afterNotifying,
  blindEmail,
  dueFindings,
  mayEmail,
  paidCallEmail,
  paidFindings,
  parseState,
  pruned,
  utcDay,
  emailsSent,
  type WatchState,
} from "@/lib/ai/paid-call-watch";

const SOURCE = "crons/check-paid-ai";

function readState(path: string): WatchState {
  try {
    return parseState(readFileSync(path, "utf8"));
  } catch {
    return parseState(null);
  }
}

function writeState(path: string, state: WatchState): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, path);
}

/** Who hears: PAID_AI_ALERT_TO, else the account that runs this Loki. */
async function recipient(): Promise<string | null> {
  const set = process.env.PAID_AI_ALERT_TO?.trim();
  if (set) return set;
  return (await getDefaultUser())?.email ?? null;
}

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const now = Date.now();
  const today = utcDay(now);
  const dir = usageDir();
  // Yesterday too: a call logged after the last run before midnight is still owed a mail.
  const days = [utcDay(now - 86_400_000), today];
  const read = dir ? days.map((d) => readUsageDay(dir, d)) : [];
  const blind = !dir || read.some((r) => r === null);

  const statePath = dir ? `${dir.replace(/\/+$/, "")}/.paid-watch.json` : null;
  const state = pruned(statePath ? readState(statePath) : parseState(null), today);

  const findings = blind ? [] : paidFindings(read.flat() as UsageEvent[]);
  let mail: { subject: string; text: string } | null = null;
  let due = dueFindings(state, findings);
  const blindKey = `${today}|blind`;

  if (blind) {
    // "Could not look" is not "no calls": say so, once a day.
    if (state.notified[blindKey] === undefined) {
      mail = blindEmail(
        !dir ? "no usage directory is set or present" : "a day's file was unreadable",
      );
      due = [];
    }
  } else if (due.length > 0) {
    mail = paidCallEmail(due, emailsSent(state, today));
  }

  if (!mail) return NextResponse.json({ ok: true, paid: findings.length, due: 0, blind });
  if (!mayEmail(state, today)) {
    logDebug({
      source: SOURCE,
      level: "warn",
      message: `daily email cap reached; ${due.length} finding(s) not mailed`,
      meta: { due: due.map((f) => f.key) },
    });
    return NextResponse.json({ ok: true, suppressed: due.length });
  }

  const to = await recipient();
  if (!to || !isMailConfigured() || !statePath) {
    logDebug({
      source: SOURCE,
      level: "error",
      message: "paid AI calls found but cannot be mailed: no recipient, mail or state path",
      meta: { hasTo: !!to, mail: isMailConfigured(), hasState: !!statePath },
    });
    return NextResponse.json({ ok: false, error: "cannot mail" }, { status: 503 });
  }

  // Mark as told BEFORE sending; undo if the send fails so the next run retries.
  const next = afterNotifying(state, due, today);
  if (blind) next.notified[blindKey] = 0;
  try {
    writeState(statePath, next);
  } catch (err) {
    logDebug({
      source: SOURCE,
      level: "error",
      message: `state not saved, nothing sent: ${err instanceof Error ? err.message : String(err)}`,
      meta: { statePath },
    });
    return NextResponse.json({ ok: false, error: "state not saved" }, { status: 503 });
  }

  const idempotencyKey = createHash("sha256")
    .update(due.map((f) => `${f.key}#${f.level}`).join(",") || blindKey)
    .digest("hex");
  const res = await sendMail(
    { from: senderFrom(), to, subject: mail.subject, text: mail.text },
    { idempotencyKey },
  );
  if (!res.sent) {
    try {
      writeState(statePath, state);
    } catch {
      /* the alert is lost until tomorrow; the error below says so */
    }
    logDebug({
      source: SOURCE,
      level: "error",
      message: `mail failed: ${res.error}`,
      meta: { subject: mail.subject },
    });
    return NextResponse.json({ ok: false, error: "send failed" }, { status: 502 });
  }
  logDebug({
    source: SOURCE,
    level: "warn",
    message: `mailed: ${mail.subject}`,
    meta: { due: due.map((f) => f.key) },
  });
  return NextResponse.json({ ok: true, mailed: true, due: due.length });
}
