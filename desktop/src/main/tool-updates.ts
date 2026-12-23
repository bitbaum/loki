/**
 * Runs each AI tool's own update on the cloud builder, once a day and never
 * under a working session (R137.5). When is lib/agents/tool-updates' to say;
 * this looks, runs the command and remembers what it did for the heartbeat.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import {
  planToolUpdate,
  toolUpdatesOn,
  type ToolUpdate,
} from '@/lib/agents/tool-updates'
import type { ProviderInventoryEntry } from '@/lib/agents/provider-inventory'
import { isPtyBusy, listPtyTabs, ptyAgentForTab, ptyDirForTab } from './pty-runtime'
import { claudeSetAside, keepClaudeStarting } from './claude-start'
import { quietExec } from '@/lib/quiet-exec'
import { readSessionCensus } from './session-census'

const LOOK_MS = 15 * 60_000
const UPDATE_TIMEOUT_MS = 5 * 60_000

const file = () => lokiStateFile('tool-updates.json')
let updates: Record<string, ToolUpdate> | null = null
let started = false

function load(): Record<string, ToolUpdate> {
  if (updates) return updates
  try {
    updates = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, ToolUpdate>
  } catch {
    updates = {}
  }
  return updates
}

function save(id: string, update: ToolUpdate): void {
  updates = { ...load(), [id]: update }
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(`${file()}.tmp`, JSON.stringify(updates, null, 2))
    fs.renameSync(`${file()}.tmp`, file())
  } catch (e) {
    console.warn(`[tool-updates] could not write: ${(e as Error).message}`)
  }
}

const run = (bin: string, args: string[]): Promise<{ ok: boolean; out: string }> =>
  quietExec(bin, args, { timeout: UPDATE_TIMEOUT_MS }).then((r) => ({
    ok: r.ok,
    out: r.ok ? `${r.stdout}${r.stderr}` : '',
  }))

/**
 * Keeps a second name for every version file while the update runs, and puts
 * back what the update took away. A second name takes no disk space.
 */
export async function keepingVersions<T>(dir: string, update: () => Promise<T>): Promise<T> {
  const held = path.join(path.dirname(dir), '.loki-versions-in-use')
  const names = fs.existsSync(dir)
    ? fs.readdirSync(dir).filter((n) => fs.statSync(path.join(dir, n)).isFile())
    : []
  fs.rmSync(held, { recursive: true, force: true })
  if (names.length) fs.mkdirSync(held, { recursive: true })
  for (const n of names) fs.linkSync(path.join(dir, n), path.join(held, n))
  try {
    return await update()
  } finally {
    for (const n of names) {
      if (!fs.existsSync(path.join(dir, n))) fs.linkSync(path.join(held, n), path.join(dir, n))
    }
    fs.rmSync(held, { recursive: true, force: true })
  }
}

async function sessionsOf(id: string, now: number): Promise<{ state: string }[]> {
  const tabs = listPtyTabs().filter((tab) => ptyAgentForTab(tab) === id)
  const folders = new Set(tabs.map((tab) => ptyDirForTab(tab)))
  const others = (await readSessionCensus(now)).sessions.filter(
    (s) => s.tool === id && !folders.has(s.cwd) && !folders.has(s.worktree),
  )
  return [...tabs.map((tab) => ({ state: isPtyBusy(tab) ? 'working' : 'idle' })), ...others]
}

async function pass(inventory: () => Promise<ProviderInventoryEntry[]>): Promise<void> {
  keepClaudeStarting()
  for (const tool of await inventory()) {
    const last = load()[tool.id] ?? null
    const now = Date.now()
    const plan = planToolUpdate({
      id: tool.id,
      installed: tool.installed && !tool.disabled,
      sessions: await sessionsOf(tool.id, now),
      last,
      now,
    })
    // Only what this user installed for itself: the system's own copies are
    // the machine's administrator's to update.
    if (plan.kind === 'leave' || !tool.path?.startsWith(os.homedir())) continue
    if (plan.kind === 'wait') {
      if (last?.waits !== plan.why)
        save(tool.id, { at: last?.at ?? null, from: last?.from ?? null, ok: last?.ok ?? false, waits: plan.why })
      continue
    }
    const bin = tool.path
    const version = async () => (await run(bin, ['--version'])).out.split('\n')[0]?.trim() ?? ''
    const before = await version()
    const done = await keepingVersions(
      path.join(os.homedir(), '.local', 'share', 'claude', 'versions'),
      () => run(bin, ['update']),
    )
    // A new version that cannot start is not the one sessions get.
    if (tool.id === 'claude') keepClaudeStarting()
    const after = await version()
    const changed = after !== before
    save(tool.id, {
      at: new Date(now).toISOString(),
      from: changed ? before : null,
      ok: done.ok && Boolean(after),
      waits: null,
    })
    console.log(`[tool-updates] ${tool.id}: ${changed ? `${before} → ${after}` : `still ${before}`}${done.ok ? '' : ' (the update failed)'}`)
  }
}

/** The inventory with what Loki last did about each tool's version. */
export function withToolUpdates(inventory: ProviderInventoryEntry[]): ProviderInventoryEntry[] {
  if (!started) return inventory
  const aside = claudeSetAside()
  return inventory.map((e) => {
    const update = load()[e.id]
    if (e.id === 'claude' && aside)
      return {
        ...e,
        update: {
          ...(update ?? { at: null, from: null, ok: true, waits: null }),
          setAside: { version: aside.broken, why: aside.why },
        },
      }
    return update ? { ...e, update } : e
  })
}

export function startToolUpdates(
  inventory: () => Promise<ProviderInventoryEntry[]>,
  onChanged: () => void,
): void {
  if (started || !toolUpdatesOn()) return
  started = true
  // Loki does the updating: Claude Code's own updater stays off inside the
  // sessions, which get this from pty-runtime.
  process.env.DISABLE_AUTOUPDATER = '1'
  let running = false
  const look = async () => {
    if (running) return
    running = true
    const said = () => JSON.stringify([load(), claudeSetAside()])
    const before = said()
    await pass(inventory).catch((e: unknown) =>
      console.warn(`[tool-updates] ${e instanceof Error ? e.message : String(e)}`),
    )
    running = false
    if (said() !== before) onChanged()
  }
  // Not in the first minutes: reopened sessions are still starting then.
  setInterval(() => void look(), LOOK_MS).unref?.()
}
