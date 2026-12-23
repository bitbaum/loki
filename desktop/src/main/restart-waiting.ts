/**
 * Which sessions a pending runner update is waiting for, as the drain script
 * wrote them down (scripts/hetzner/drain-and-restart-runner.sh). The 22 Dec
 * update sat four hours behind sessions nothing named (R134-14).
 */
import { readFileSync, statSync } from 'fs'
import { sandboxContainerName } from '@/lib/agent-execution/sandbox'
import { listPtyTabs, runnerWorkspaceId } from './pty-runtime'

const FILE = process.env.LOKI_RUNNER_WAITING_FILE || '/run/loki-drain/loki-box-runner.waiting'
/** The drain rewrites it every look; an older one is from a drain that is gone. */
const FRESH_MS = 2 * 60_000

export function restartWaitingOn(now = Date.now()): string[] | null {
  try {
    if (now - statSync(FILE).mtimeMs > FRESH_MS) return null
    const names = readFileSync(FILE, 'utf8').split('\n').filter((l) => l.trim())
    if (names.length === 0) return null
    const boxes = new Map(
      listPtyTabs().map((tab) => [sandboxContainerName(runnerWorkspaceId(tab)), tab]),
    )
    return names.slice(0, 12).map((n) => boxes.get(n) ?? n)
  } catch {
    return null
  }
}
