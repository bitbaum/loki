/**
 * Watches the open sessions' own logs for a changed model or effort (R35).
 * One file size per session every few seconds; a log is read only when it
 * grew, and only its end. A change is reported at once, not at the next
 * heartbeat.
 */
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { sessionSettingsOf, type SessionSettings } from '@/lib/session-settings'
import { codexLog } from './session-transcript-read'
import { newestLog, readRange } from './transcript-streamer'

const EVERY_MS = 5_000
/** Finding a session's file reads folders: less often than reading its size. */
const FIND_MS = 30_000
const TAIL_BYTES = 256 * 1024

export type WatchedSession = {
  tab: string
  dir: string
  agent: string
  startedAt: number
  sessionId?: string
}

type Seen = {
  startedAt: number
  file: string | null
  foundAt: number
  size: number
  settings: SessionSettings
}
const seen = new Map<string, Seen>()

async function logOf(s: WatchedSession, shared: boolean, home: string): Promise<string | null> {
  if (s.agent === 'codex') return shared ? null : codexLog(s.dir, home)
  const newest = (await newestLog(s.dir))?.file ?? null
  if (!shared || !newest) return newest
  // Two sessions in one folder: the newest log may be the other one's.
  return s.sessionId ? path.join(path.dirname(newest), `${s.sessionId}.jsonl`) : null
}

/** One look at every open session: the ones whose settings changed. */
export async function readSessionSettings(
  sessions: readonly WatchedSession[],
  now = Date.now(),
  home = os.homedir(),
): Promise<Array<{ tab: string; settings: SessionSettings }>> {
  const changed: Array<{ tab: string; settings: SessionSettings }> = []
  const open = new Set(sessions.map((s) => s.tab.toLowerCase()))
  for (const key of seen.keys()) if (!open.has(key)) seen.delete(key)
  for (const s of sessions) {
    if (s.agent !== 'claude' && s.agent !== 'codex') continue
    const key = s.tab.toLowerCase()
    let was = seen.get(key)
    if (!was || was.startedAt !== s.startedAt) {
      was = { startedAt: s.startedAt, file: null, foundAt: 0, size: -1, settings: {} }
      seen.set(key, was)
    }
    try {
      if (now - was.foundAt >= FIND_MS) {
        const shared = sessions.some((o) => o !== s && o.dir === s.dir && o.agent === s.agent)
        const file = await logOf(s, shared, home)
        if (file !== was.file) was.size = -1
        was.file = file
        was.foundAt = now
      }
      if (!was.file) continue
      const st = await fs.stat(was.file)
      // Not written since this session began: an earlier conversation.
      if (st.size === was.size || st.mtimeMs < s.startedAt) continue
      was.size = st.size
      const text = await readRange(was.file, Math.max(0, st.size - TAIL_BYTES), st.size)
      const next = { ...was.settings, ...sessionSettingsOf(s.agent, text) }
      const old = was.settings
      if (
        next.model !== old.model ||
        next.effort !== old.effort ||
        next.permission !== old.permission
      ) {
        changed.push({ tab: s.tab, settings: next })
      }
      was.settings = next
    } catch {
      // The log was removed: look for it again at the next pass.
      was.foundAt = 0
    }
  }
  return changed
}

export function watchSessionSettings(
  sessions: () => readonly WatchedSession[],
  onChange: (tab: string, settings: SessionSettings) => void,
): () => void {
  let busy = false
  const timer = setInterval(() => {
    if (busy) return
    busy = true
    void readSessionSettings(sessions())
      .then((changed) => changed.forEach((c) => onChange(c.tab, c.settings)))
      .catch(() => undefined)
      .finally(() => {
        busy = false
      })
  }, EVERY_MS)
  timer.unref()
  return () => clearInterval(timer)
}
