/**
 * The runner's half of a handoff (redesign PRD R89): the session whose AI tool
 * ran out is closed with its files kept, and the next tool starts in the same
 * folder with a note of where things stood. Who goes on is decided by the
 * server (lib/handoff); this only refuses when the session works again.
 */
import { readSessionTranscript } from './session-transcript-read'
import { conversationExcerpt } from '@/lib/continue-in-cloud'
import { isTranscriptProvider } from '@/lib/transcript-providers'
import { redactSecrets } from '@/lib/secret-redact'
import { detectSessionWaiting } from '@/lib/agents/session-steering'
import { execFileSync } from 'node:child_process'
import { HANDOFF_DIFF_PATHS, successorBrief } from '@/lib/handoff/successor-brief'
import { providerLabel } from '@/config/quota-alternatives'
import type { AgentOption } from '@/lib/agent-registry'
import type { SessionEnd } from '@/lib/session-end'
import { endedSessions, updateSessionEnd } from './session-ends'
import {
  injectPty,
  isPtyBacked,
  launchAgentPty,
  peekPtyBuffer,
  ptyAtLimit,
  ptyAgentForTab,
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
  from: string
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
    if (ptyAgentForTab(tab) !== input.from || !ptyAtLimit(tab)) throw new Error(HANDOFF_WORKS_AGAIN)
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
  const git = (args: string[]) => {
    try {
      return execFileSync('git', ['-C', folder, ...args], {
        encoding: 'utf8', timeout: 5000, maxBuffer: 256_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim()
    } catch {
      return ''
    }
  }
  const branch = git(['branch', '--show-current'])
  const diff = git(['diff', '--no-ext-diff', '--no-textconv', 'HEAD', '--', ...HANDOFF_DIFF_PATHS])
  const provider = isTranscriptProvider(input.from) ? input.from : undefined
  const transcript = provider ? await readSessionTranscript({
    tab, dir: folder, provider, sessionId: started?.sessionId, last: 12,
  }).catch(() => null) : null
  const messages = transcript ? conversationExcerpt(transcript.items.flatMap(({ role, text, at }, index) =>
    role === 'tool' ? [] : [{ kind: role, id: String(index), at, text: redactSecrets(text) }]
  )) : ''
  const context = messages && !input.context?.includes('The last messages (newest last):')
    ? [input.context, 'The last messages (newest last):', messages].filter(Boolean).join('\n\n')
    : input.context ?? ''
  const brief = successorBrief(context, branch, diff)
  await launchAgentPty(tab, folder, agent, input.model, undefined, false, {
    name: started?.name ?? end.task,
    effort: input.effort,
    permission: input.permission ?? started?.permission,
  })
  const ready = await waitForPtyReady(tab)
  await new Promise((r) => setTimeout(r, ready ? 1_500 : 0))
  if (!ready) throw new Error('The next AI tool did not become ready. Open its terminal to see what it needs.')
  if (detectSessionWaiting(agent, peekPtyBuffer(tab)?.slice(-6000))) {
    throw new Error('The next AI tool needs a response in its terminal before it can continue.')
  }
  try {
    injectPty(tab, brief)
  } catch {
    throw new Error('Loki could not deliver the session handoff.')
  }
  updateSessionEnd(tab, { resumedAt: new Date().toISOString(), handedTo: providerLabel(agent) })
}
