/**
 * Every AI tool session on this machine, for the heartbeat (redesign PRD
 * 6.5.1 point 5, item R12.1a). The rules are in lib/agents/session-census;
 * this file only asks: Claude's own list (`claude agents --json`), the
 * running processes of every AI tool, and the top folder of each session's
 * checkout or worktree.
 *
 * Read at most once a minute and kept in between. A command that fails or
 * takes too long gives no list for that tool, and its processes are then
 * what is reported: never an error in the heartbeat, never a made-up session.
 */
import { execFile } from 'child_process'
import { listAgentRegistry } from '@/lib/agent-registry'
import { mergeCensus, parseClaudeAgents, type SessionCensus } from '@/lib/agents/session-census'
import { getAgentProcesses } from '@/lib/control-fast-state'

const REREAD_MS = 60_000
const COMMAND_TIMEOUT_MS = 8_000

const run = (command: string, args: string[], cwd?: string): Promise<string | null> =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: COMMAND_TIMEOUT_MS, cwd, maxBuffer: 4_000_000 }, (error, stdout) =>
      resolve(error ? null : String(stdout)),
    )
  })

// A folder's top does not move: asked once per folder.
const tops = new Map<string, string | null>()
async function topOf(cwd: string): Promise<string | null> {
  if (tops.has(cwd)) return tops.get(cwd) ?? null
  const answer = (await run('git', ['rev-parse', '--show-toplevel'], cwd))?.trim() || null
  if (tops.size > 500) tops.clear()
  tops.set(cwd, answer)
  return answer
}

let census: SessionCensus | null = null

export async function readSessionCensus(now: number): Promise<SessionCensus> {
  if (census && now - census.readAt < REREAD_MS) return census
  const listed = parseClaudeAgents((await run('claude', ['agents', '--json'])) ?? '')
  const processes = getAgentProcesses(listAgentRegistry())
  const folders = [...new Set([...listed.map((s) => s.cwd), ...processes.map((p) => p.cwd)])]
  const top = new Map<string, string | null>()
  for (const folder of folders.slice(0, 100)) top.set(folder, await topOf(folder))
  census = { readAt: now, sessions: mergeCensus(listed, processes, (cwd) => top.get(cwd) ?? null) }
  return census
}
