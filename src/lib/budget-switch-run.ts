/** Moves the sessions lib/budget-switch names, once each, and says so. */
import { insertAlert, listRecentAlertsOfType } from "@/db/queries/alerts";
import { enqueuePendingCommand, getCommandById } from "@/db/queries/pending-commands";
import { commandOfKind } from "@/config/agent-commands";
import { modelLabel } from "@/lib/claude-transcript";
import { budgetSwitches, type BudgetSwitch } from "@/lib/budget-switch";
import { readSwitchPolicy } from "@/lib/machines/switch-policy-store";
import { pushToUser } from "@/lib/push-fanout";
import { sendSessionKeys } from "@/lib/session-keys";
import { loadSessionIndex } from "@/lib/session-index-load";
import { switchModel } from "@/lib/tool-menu-drive";

const TYPE = "session_model_changed";
const EVERY_MS = 60_000;
const REMEMBER_MS = 7 * 24 * 60 * 60_000;
const SCREEN_WAIT_MS = 15_000;
const lastLook = new Map<string, number>();
/** Accounts whose lists are being read now: that can take over a minute. */
const busy = new Set<string>();

/** The session's screen, asked of the machine that has it. */
async function readScreen(userId: string, s: BudgetSwitch): Promise<string | null> {
  const id = await enqueuePendingCommand({
    userId,
    type: "peek_tab",
    payload: { tab: s.tab, channel: s.channel },
  });
  const until = Date.now() + SCREEN_WAIT_MS;
  while (Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 700));
    const command = await getCommandById(id);
    if (!command?.executedAt) continue;
    const result = command.result as { ok?: boolean; text?: string } | null;
    return result?.ok ? (result.text ?? null) : null;
  }
  return null;
}

async function switchForBudget(userId: string, now: number): Promise<void> {
  const policy = await readSwitchPolicy(userId);
  // Nothing is automatic for most accounts: no list is read for them.
  if (![policy.tools, policy.models].some((m) => Object.values(m).includes("automatic"))) return;
  const due = budgetSwitches(await loadSessionIndex(userId), policy);
  if (due.length === 0) return;
  const before = await listRecentAlertsOfType(userId, TYPE, new Date(now - REMEMBER_MS));
  const done = new Set(before.map((a) => (a.metadata as { key?: string } | null)?.key));
  for (const s of due) {
    const key = `${s.channel}:${s.tab}:${s.model}`.toLowerCase();
    const command = commandOfKind(s.tool, "model")?.text.split(/\s+/)[0];
    if (done.has(key) || !command) continue;
    const result = await switchModel(
      {
        read: () => readScreen(userId, s),
        onKey: async (keys) => {
          await sendSessionKeys(userId, { tab: s.tab, channel: s.channel }, keys);
        },
      },
      command,
      s,
    );
    const url = `/terminal?tab=${encodeURIComponent(s.tab)}`;
    const name = modelLabel(s.model);
    const asked = result === "asked";
    // Remembered either way: a list that did not open is not opened every minute.
    await insertAlert({
      userId,
      type: TYPE,
      severity: "info",
      title: asked ? `${s.tab} goes on with ${name}` : `${s.tab} stays on its model`,
      description: asked
        ? `${s.line} Only this session changed; choose Model in it to change back.`
        : `${s.line} Loki tried to change it and its model list did not offer that for one session.`,
      actionUrl: url,
      metadata: { key, tab: s.tab, model: s.model, result },
    });
    if (asked) {
      await pushToUser(userId, {
        title: `${s.tab} goes on with ${name}`,
        body: s.line,
        url,
        tag: `session-model:${s.tab}`,
      });
    }
  }
}

/** From the heartbeat, at most once a minute per account; never in its way. */
export function switchForBudgetSoon(userId: string, now = Date.now()): void {
  if (busy.has(userId) || now - (lastLook.get(userId) ?? 0) < EVERY_MS) return;
  lastLook.set(userId, now);
  busy.add(userId);
  void switchForBudget(userId, now)
    .catch((err) => console.error("[budget-switch] could not change a model:", err))
    .finally(() => busy.delete(userId));
}
