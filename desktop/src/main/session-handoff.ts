/**
 * The runner's half of a handoff (redesign PRD R89): the session whose AI tool
 * ran out is closed with its files kept, and the next tool starts in the same
 * folder with a note of where things stood. Who goes on is decided by the
 * server (lib/handoff); this only refuses when the session works again.
 */
import { healBrief } from '@/lib/session-heal'
import { providerLabel } from '@/config/quota-alternatives'
import type { AgentOption } from '@/lib/agent-registry'
import type { SessionEnd } from '@/lib/session-end'
import { healFacts } from './session-heal'
import { endedSessions, updateSessionEnd } from './session-ends'
import {
  injectPty,
  isPtyBacked,
  launchAgentPty,
  ptyAtLimit,
  ptyDirForTab,
  ptyStartedForTab,
  terminatePty,
  waitForPtyReady,
} from './pty-runtime'

export const HANDOFF_WORKS_AGAIN =
  'The session is working again, so it was not handed on.'

/** The folder of the session to go on with, or null when it was not here. */
export function handoffFolder(tab: string): string | null {
  const key = tab.toLowerCase()
  if (isPtyBacked(tab)) return ptyDirForTab(tab)
  return endedSessions().find((e) => e.tab.toLowerCase() === key)?.folder ?? null
}

export async function takeOverSession(input: {
  tab: string
  agent: AgentOption
  folder: string
  context?: string
  model?: string
  effort?: string
  permission?: 'ask' | 'auto' | 'full'
}): Promise<void> {
  const { tab, agent, folder } = input
  const key = tab.toLowerCase()
  const started = ptyStartedForTab(tab)
  if (isPtyBacked(tab)) {
    if (!ptyAtLimit(tab)) throw new Error(HANDOFF_WORKS_AGAIN)
    await terminatePty(tab, 'quota')
    await new Promise((r) => setTimeout(r, 400))
  }
  const end: SessionEnd = endedSessions().find((e) => e.tab.toLowerCase() === key) ?? {
    tab,
    why: 'quota',
    at: new Date().toISOString(),
    unexpected: true,
    folder,
  }
  const facts = await healFacts(folder)
  await launchAgentPty(tab, folder, agent, input.model, undefined, false, {
    name: started?.name ?? end.task,
    effort: input.effort,
    permission: input.permission ?? started?.permission,
  })
  const ready = await waitForPtyReady(tab)
  await new Promise((r) => setTimeout(r, ready ? 1_500 : 0))
  injectPty(tab, healBrief(end, facts, { by: providerLabel(agent), context: input.context }))
  updateSessionEnd(tab, { resumedAt: new Date().toISOString(), handedTo: providerLabel(agent) })
}
