/**
 * The runner brings a stopped session back (redesign PRD R136): the same AI
 * tool, conversation and folder, with a short note of where things stood.
 * What to do is lib/session-heal; this does it.
 */
import { execFileSync } from 'node:child_process'
import { healBrief, healPlan, HEAL_WINDOW_MS, type HealFacts } from '@/lib/session-heal'
import { isHealCheckTab } from '@/lib/heal-check'
import type { SessionEnd } from '@/lib/session-end'
import { redactedErrorText } from '@/lib/secret-redact'
import type { AgentOption } from '@/lib/agent-registry'
import {
  injectPty,
  isPtyBacked,
  launchAgentPty,
  ptyStartedForTab,
  waitForPtyReady,
} from './pty-runtime'
import { lastAskedIn } from './prompt-reporter'
import { onSessionEnd, updateSessionEnd } from './session-ends'

/** Long enough for the stopped session to be torn down, well inside a minute. */
const HEAL_AFTER_MS = 20_000
/** The composer needs a moment after the screen is up. */
const COMPOSER_SETTLE_MS = 1_500

let checkBrief: { tab: string; brief: string } | null = null
/** The note a test session would have been given (heal-check). */
export function briefOf(tab: string): string | null {
  return checkBrief?.tab === tab ? checkBrief.brief : null
}

const pending = new Set<string>()
const healed = new Map<string, number[]>()

function gitLines(dir: string, args: string[]): string[] {
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', timeout: 10_000 })
      .split('\n')
      .filter((l) => l.trim())
  } catch {
    return []
  }
}

export async function healFacts(dir: string): Promise<HealFacts> {
  return {
    lastAsked: await lastAskedIn(dir).catch(() => null),
    lastCommit: gitLines(dir, ['log', '-1', '--format=%h %s'])[0] ?? null,
    uncommitted: gitLines(dir, ['status', '--porcelain']),
  }
}

async function bringBack(
  end: SessionEnd,
  started: ReturnType<typeof ptyStartedForTab>,
): Promise<void> {
  const { tab, folder, provider } = end
  // Somebody already started it again.
  if (isPtyBacked(tab) || !folder || !provider) return
  const facts = await healFacts(folder)
  await launchAgentPty(tab, folder, provider as AgentOption, end.model, started?.sessionId, true, {
    name: end.task,
    effort: end.effort,
    permission: started?.permission,
  })
  const ready = await waitForPtyReady(tab)
  await new Promise((r) => setTimeout(r, ready ? COMPOSER_SETTLE_MS : 0))
  const brief = healBrief(end, facts)
  // Loki's own test session is asked nothing: the note is looked at instead.
  if (isHealCheckTab(tab)) checkBrief = { tab, brief }
  else injectPty(tab, brief)
  updateSessionEnd(tab, { resumedAt: new Date().toISOString() })
}

export function startSessionHeal(onChanged: () => void, afterMs = HEAL_AFTER_MS): void {
  onSessionEnd((end) => {
    const key = end.tab.toLowerCase()
    // A stop and the exit that follows it are one end.
    if (pending.has(key)) return
    const now = Date.now()
    const earlier = (healed.get(key) ?? []).filter((at) => now - at < HEAL_WINDOW_MS)
    const plan = healPlan(end, earlier, now)
    if (plan.kind === 'leave') return
    if (plan.kind === 'say') {
      // After the write that is telling us, not inside it.
      setImmediate(() => {
        updateSessionEnd(end.tab, { notResumed: plan.why })
        onChanged()
      })
      return
    }
    pending.add(key)
    healed.set(key, [...earlier, now])
    // Read now: the runner forgets a tab a few seconds after it exits.
    const started = ptyStartedForTab(end.tab)
    setTimeout(() => {
      bringBack(end, started)
        .catch((e) => {
          const reason = redactedErrorText(e)
          console.warn(`[session-heal] ${end.tab}: ${reason}`)
          updateSessionEnd(end.tab, { notResumed: reason.slice(0, 160) })
        })
        .finally(() => {
          pending.delete(key)
          onChanged()
        })
    }, afterMs).unref()
  })
}
