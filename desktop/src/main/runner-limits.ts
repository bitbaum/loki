/**
 * The limits a person set on Compute, from the heartbeat's answer (R76). Every
 * check reads its setting from the environment when it runs, so a changed
 * value counts at the next one. A limit taken away is the machine's own again.
 */
import { limitsEnv, parseMachineLimits } from '@/lib/machines/limits'

const own = new Map<string, string | undefined>()

export function applyMachineLimits(
  raw: unknown,
  env: Record<string, string | undefined> = process.env,
): string[] {
  const changed: string[] = []
  for (const [key, value] of Object.entries(limitsEnv(parseMachineLimits(raw)))) {
    if (!own.has(key)) own.set(key, env[key])
    const next = value ?? own.get(key)
    if (env[key] === next) continue
    if (next === undefined) delete env[key]
    else env[key] = next
    changed.push(`${key}=${next ?? 'own'}`)
  }
  if (changed.length > 0) console.log(`[limits] ${changed.join(', ')}`)
  return changed
}
