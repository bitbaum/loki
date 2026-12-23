/**
 * Keeps Claude Code startable on the cloud builder (R137.9). When the newest
 * version cannot start, new sessions use the newest one that does, and go back
 * to the newer one as soon as it starts. Only there: on a person's own
 * computer Loki says what is wrong and moves nothing.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import {
  claudeVersionFile,
  linkedClaudeVersion,
  pointClaudeAt,
  tryStart,
  fallBackToWorkingClaude,
  type ClaudeFallback,
} from '@/lib/agents/claude-versions'
import { sealedSessions } from '@/lib/command-guard'

const file = () => lokiStateFile('claude-fallback.json')

/** The newer version that is set aside now, and why; null when none is. */
export function claudeSetAside(): ClaudeFallback | null {
  try {
    const f = JSON.parse(fs.readFileSync(file(), 'utf8')) as ClaudeFallback
    return f.broken && f.using && f.why ? f : null
  } catch {
    return null
  }
}

function write(f: ClaudeFallback | null): void {
  try {
    if (!f) return fs.rmSync(file(), { force: true })
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), JSON.stringify(f, null, 2))
  } catch (e) {
    console.warn(`[claude-start] could not write: ${(e as Error).message}`)
  }
}

/** True when it changed which version new sessions start. */
export function keepClaudeStarting(
  home = os.homedir(),
  start: (bin: string) => string | null = tryStart,
  env: Record<string, string | undefined> = process.env,
): boolean {
  if (!sealedSessions(env)) return false
  try {
    const aside = claudeSetAside()
    if (aside && linkedClaudeVersion(home) === aside.using) {
      if (!fs.existsSync(claudeVersionFile(home, aside.broken))) write(null)
      else if (start(claudeVersionFile(home, aside.broken)) === null) {
        pointClaudeAt(home, aside.broken)
        write(null)
        console.log(`[claude-start] ${aside.broken} starts again and is used`)
        return true
      }
    }
    const fell = fallBackToWorkingClaude(home, start)
    if (!fell) {
      // Another version was put in place since, and it starts.
      if (aside && linkedClaudeVersion(home) !== aside.using) write(null)
      return false
    }
    write(fell)
    console.warn(`[claude-start] ${fell.broken} can't start: ${fell.why}; using ${fell.using}`)
    return true
  } catch (e) {
    console.warn(`[claude-start] ${e instanceof Error ? e.message : String(e)}`)
    return false
  }
}
