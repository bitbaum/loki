import fs from 'node:fs'
import path from 'node:path'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import type { ProviderInventoryEntry } from '@/lib/agents/provider-inventory'

const names: Record<string, string> = {
  claude: 'claude-cli',
  codex: 'codex-cli',
  gemini: 'gemini-cli',
  grok: 'grok-cli',
}
const file = () => lokiStateFile('engine-resets.json')

function resets(now: number): Record<string, number> {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, unknown>
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] > now))
  } catch {
    return {}
  }
}

export function noteEngineReset(limit: { engine: string; model: string | null; until: number | null }) {
  const engine = names[limit.engine]
  const now = Date.now()
  if (!engine || !limit.until || limit.until <= now) return
  const key = limit.model ? `${engine}:${limit.model}` : engine
  const current = resets(now)
  if ((current[key] ?? 0) >= limit.until) return
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true, mode: 0o700 })
    fs.writeFileSync(file() + '.new', JSON.stringify({ ...current, [key]: limit.until }) + '\n', { mode: 0o600 })
    fs.renameSync(file() + '.new', file())
  } catch {
    // The current pane still reports the refusal through its waiting status.
  }
}

export function withEngineResets(inventory: ProviderInventoryEntry[]): ProviderInventoryEntry[] {
  const current = resets(Date.now())
  return inventory.map((entry) => {
    const engine = names[entry.id]
    if (!engine) return entry
    const until = Math.max(0, ...Object.entries(current).flatMap(([key, at]) =>
      key === engine || key.startsWith(engine + ':') ? [at] : []))
    return until ? { ...entry, cooldownUntil: until } : entry
  })
}

export function resetForEngine(id: string, model?: string): number | null {
  const engine = names[id]
  if (!engine) return null
  const current = resets(Date.now())
  const entries = Object.entries(current)
  return Math.max(0, ...entries.flatMap(([key, until]) =>
    key === engine || (model ? key === engine + ':' + model : key.startsWith(engine + ':')) ? [until] : [])) || null
}
