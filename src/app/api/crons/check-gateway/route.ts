// Cron target — is the OpenClaw gateway answering?
//
// WhatsApp and the Telegram chat are both carried by the gateway on this box.
// It died on 2026-10-08 and nothing said so for a week (see lib/gateway-health.ts
// for the whole story). This probes it on the clock and closes the loop:
//   1. DETECT  — one HTTP request to the gateway; any answer means it is up.
//   2. RAISE   — one in-app alert per outage (deduped until it clears) and one
//                Telegram message saying how to restart it. Telegram here goes
//                through the Bot API directly, so it works while the gateway
//                that normally carries the chat is the thing that is down.
//   3. CLEAR   — when it answers again, the alert falls (so the NEXT outage is
//                not swallowed by a flag that never fell) and one recovery
//                message says so.
//
//   4. INBOX   — the gateway can answer HTTP while its Telegram channel collects
//                nothing (2026-11-23: a screenshot sent to the chat reached no
//                one, and every check was green). Telegram's own view of the
//                chat bot (lib/telegram/inbox.ts) raises a
//                second alert. Skipped while the gateway itself is down: that
//                alert already says the chat is unread.
//
// Schedule: every 10 min (systemd timer, scripts/install-hetzner-crons.sh).
// Scoped to fleet-autopilot users, the same population as check-runner-stall.

import { type NextRequest, NextResponse } from "next/server";
import { requireCronAuth } from "@/lib/cron-auth";
import { APP_URL } from "@/config/brand";
import { logDebug } from "@/db/queries/debug-logs";
import { OPENCLAW_GATEWAY_URL } from "@/lib/constants";
import { getFleetAutopilotUserIds } from "@/db/queries/beacon-settings";
import {
  dismissActiveAlertsByType,
  getUserIdsWithActiveAlertType,
  insertActiveAlertOnce,
} from "@/db/queries/alerts";
import { notifyPerson } from "@/lib/notify/person";
import { getOperatorUser } from "@/db/queries/users";
import { gatewayTransition, probeGateway } from "@/lib/gateway-health";
import { probeTelegramInbox, telegramInboxVerdict } from "@/lib/telegram/inbox";

const GATEWAY_UP_URL = "https://github.com/bitbaum/loki/actions/workflows/openclaw-gateway-up.yml";
import { COMMS_COPY } from "@/config/comms";

const ALERT_TYPE = "gateway_down";
const INBOX_ALERT_TYPE = "telegram_inbox_stuck";

// The chat bot's waiting-update count at the previous tick. Held in the
// server process: a restart forgets it, which only delays a "stuck" verdict
// by one tick (10 min), never invents one.
let lastInboxPending: number | null = null;

export async function GET(req: NextRequest) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const probe = await probeGateway(OPENCLAW_GATEWAY_URL);
  const users = await getFleetAutopilotUserIds();
  const flagged = new Set(await getUserIdsWithActiveAlertType(ALERT_TYPE));
  const c = COMMS_COPY.gateway;
  let raised = 0;
  let cleared = 0;

  // Users with a flag up are considered too, even if they dropped out of the
  // fleet list: a flag that can never fall is a flag that only works once.
  for (const userId of new Set([...users, ...flagged])) {
    const move = gatewayTransition(probe.up, flagged.has(userId));
    if (move === "raise") {
      const created = await insertActiveAlertOnce({
        userId,
        type: ALERT_TYPE,
        severity: "urgent",
        title: c.downTitle,
        description: c.downBody(probe.detail),
        actionUrl: "/compute/health",
        metadata: { detail: probe.detail },
      });
      if (created) raised++;
    } else if (move === "clear") {
      const n = await dismissActiveAlertsByType(userId, ALERT_TYPE);
      if (n > 0) {
        cleared++;
        // Back up: nothing to do, so nothing on the phone (owner, 2026-11-02).
      }
    }
  }

  // The chat bot's inbox. Same raise/clear table as the gateway, its own flag.
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const inbox = token ? await probeTelegramInbox(token) : null;
  const verdict = inbox ? telegramInboxVerdict(inbox, lastInboxPending) : null;
  if (inbox?.known) lastInboxPending = inbox.pending;
  let inboxRaised = 0;
  let inboxCleared = 0;
  if (probe.up && verdict && verdict.stuck !== null) {
    const ci = COMMS_COPY.telegramInbox;
    const inboxFlagged = new Set(await getUserIdsWithActiveAlertType(INBOX_ALERT_TYPE));
    for (const userId of new Set([...users, ...inboxFlagged])) {
      const move = gatewayTransition(!verdict.stuck, inboxFlagged.has(userId));
      if (move === "raise") {
        const created = await insertActiveAlertOnce({
          userId,
          type: INBOX_ALERT_TYPE,
          severity: "urgent",
          title: ci.downTitle,
          description: ci.downBody(verdict.detail),
          actionUrl: "/compute/health",
          metadata: { detail: verdict.detail },
        });
        if (created) inboxRaised++;
      } else if (move === "clear") {
        inboxCleared += await dismissActiveAlertsByType(userId, INBOX_ALERT_TYPE);
      }
    }
  }

  // ONE message per outage, not one per account: the loop above raises a row
  // for every fleet user, and the chat is a single person's. One tap restarts
  // it: the gateway-up workflow, which works while the gateway (and so the
  // Telegram chat itself) is down.
  const operator = raised > 0 ? await getOperatorUser() : null;
  if (operator) {
    void notifyPerson(operator.id, {
      source: "gateway",
      category: "servers",
      text: c.downTelegram(probe.detail),
      buttons: [[{ text: "Restart the gateway", url: GATEWAY_UP_URL }]],
      key: "gateway-down",
    }).catch(() => undefined);
  }
  // Outbound still works when only the inbox is stuck (sendMessage does not
  // need anyone polling), so the chat itself can say it is not being read.
  const inboxOperator = inboxRaised > 0 && verdict ? await getOperatorUser() : null;
  if (inboxOperator && verdict) {
    void notifyPerson(inboxOperator.id, {
      source: "gateway",
      category: "servers",
      text: COMMS_COPY.telegramInbox.downTelegram(verdict.detail),
      buttons: [[{ text: "See what Loki sees", url: `${APP_URL}/compute/health` }]],
      key: "telegram-inbox-stuck",
    }).catch(() => undefined);
  }

  // Heartbeat: a healthy tick logs too, so this janitor's silence is
  // distinguishable from "the gateway is fine".
  await logDebug({
    source: "crons/check-gateway",
    level: probe.up && verdict?.stuck !== true ? "info" : "warn",
    message: `gateway ${probe.up ? "up" : "DOWN"} (${probe.detail}); ${users.length} user(s), ${raised} raised, ${cleared} cleared; telegram inbox ${inboxWord(verdict?.stuck)} (${verdict?.detail ?? "no TELEGRAM_BOT_TOKEN"}), ${inboxRaised} raised, ${inboxCleared} cleared`,
    meta: {
      up: probe.up,
      detail: probe.detail,
      users: users.length,
      raised,
      cleared,
      inbox: verdict ? { stuck: verdict.stuck, detail: verdict.detail } : null,
      inboxRaised,
      inboxCleared,
    },
  });

  return NextResponse.json({
    ok: true,
    up: probe.up,
    detail: probe.detail,
    raised,
    cleared,
    inbox: verdict,
    inboxRaised,
    inboxCleared,
  });
}

function inboxWord(stuck: boolean | null | undefined): string {
  if (stuck === true) return "STUCK";
  if (stuck === false) return "ok";
  return "unknown";
}
