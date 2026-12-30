/**
 * Whether this process should leave the agent to loki-agent.service.
 *
 * The user service is one per login, not one per HOME. A throwaway HOME
 * (the laptop walk) still sees that service, and must not be treated as
 * the same agent. The unit itself starts only when
 * %h/.config/loki/fleet-runner-token exists, so the check reads that file
 * under the current HOME, and only when HOME is the real home.
 */
import { existsSync } from 'fs'
import { homedir, userInfo } from 'os'
import { join } from 'path'
import { execFileSync } from 'child_process'

export function agentTokenPath(home: string): string {
  return join(home, '.config', 'loki', 'loki-desktop-token')
}

/** True when this HOME is the one loki-agent.service runs for. */
export function sameAgentHome(home: string, realHome: string, tokenPresent: boolean): boolean {
  return home === realHome && tokenPresent
}

export function otherAgentRunning(): boolean {
  const home = homedir()
  let realHome = home
  try {
    realHome = userInfo().homedir
  } catch {
    realHome = home
  }
  const tokenPresent =
    existsSync(agentTokenPath(home)) || existsSync(join(home, '.config', 'loki', 'fleet-runner-token'))
  if (!sameAgentHome(home, realHome, tokenPresent)) return false
  try {
    execFileSync('systemctl', ['--user', 'is-active', '--quiet', 'loki-agent.service'], {
      stdio: 'ignore',
    })
    return true
  } catch {
    return false
  }
}
