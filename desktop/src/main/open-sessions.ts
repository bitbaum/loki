/**
 * Sessions that were open when Loki Desktop went away. Its terminals end with
 * it, and nothing wrote that down: after a quit, an update or a computer that
 * was switched off, the sessions were simply not in the list any more. Now
 * each is listed under Earlier with the reason, and Resume opens the same
 * conversation again.
 */
import { join } from 'node:path'
import { isPersonTab } from '@/lib/home-terminal'
import { baseProjectKey } from '@/lib/run-tab'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import { isPtyBusy, listPtyTabs, noteSessionEnd } from './pty-runtime'
import { recordSessionEnd } from './session-ends'
import { enableTabMemory, noteWorkingTabs, takeLostTabs, WORK_LOOK_MS } from './tab-memory'

/** At the start: list what the last run of the app still had open. */
export function startOpenSessionRecord(): void {
  enableTabMemory(lokiStateFile(join('desktop', 'open-tabs.json')))
  const { tabs, seenAt } = takeLostTabs()
  for (const t of tabs) {
    if (isPersonTab(t.tab)) continue
    recordSessionEnd({
      tab: t.tab,
      why: 'app-closed',
      now: seenAt,
      folder: t.dir,
      model: t.model,
      effort: t.effort,
      task: t.name,
      provider: t.agent,
      projectKey: baseProjectKey(t.tab),
    })
  }
  // Keeps the time the sessions were last seen, for an end nobody announced.
  setInterval(() => noteWorkingTabs(isPtyBusy), WORK_LOOK_MS).unref()
}

/** On quit, while the sessions are still there to be named. */
export function recordOpenSessionsClosed(): void {
  for (const tab of listPtyTabs()) {
    if (!isPersonTab(tab)) noteSessionEnd(tab, 'app-closed', false)
  }
  takeLostTabs()
}
