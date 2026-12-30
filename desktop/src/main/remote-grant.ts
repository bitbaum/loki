/**
 * Standing screen permission for this computer.
 * The restore token is written only after the person at the machine allowed
 * the portal, and the file is readable only by that user.
 */
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const DIR = join(homedir(), '.loki')

function tokenPath(mode: 'view' | 'control'): string {
  return join(DIR, mode === 'control' ? 'remote-control-token' : 'remote-view-token')
}

export function readRestoreToken(mode: 'view' | 'control'): string {
  try {
    const file = tokenPath(mode)
    if (!existsSync(file)) return ''
    return readFileSync(file, 'utf8').trim()
  } catch {
    return ''
  }
}

export function saveRestoreToken(mode: 'view' | 'control', token: string): void {
  const value = token.trim()
  if (!value) return
  mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const file = tokenPath(mode)
  writeFileSync(file, value, { encoding: 'utf8', mode: 0o600 })
  chmodSync(file, 0o600)
}

function kdePermission(table: string, allowed: boolean): void {
  try {
    execFileSync('flatpak', ['permission-set', 'kde-authorized', table, 'loki-desktop', allowed ? 'yes' : 'no'], {
      stdio: 'ignore',
    })
  } catch {
    // Not every desktop has this store. The restore token is the portable record.
  }
}

/** Remember a grant the person just made, including KDE's permission store. */
export function rememberPortalGrant(mode: 'view' | 'control'): void {
  kdePermission('screencast', true)
  if (mode === 'control') kdePermission('remote-desktop', true)
}

/**
 * Ask once, while the person is at this computer. A later view reuses the
 * saved permission and does not open the dialog again.
 */
export async function grantStandingAccess(mode: 'view' | 'control'): Promise<boolean> {
  if (process.platform !== 'linux' || !process.env.WAYLAND_DISPLAY) return true
  const input = await import('./remote-input')
  const ok = mode === 'control' ? await input.prepareRemoteControl() : await input.prepareRemoteView()
  if (ok) rememberPortalGrant(mode)
  return ok
}

/** Drop the standing permission. The next view asks again, at the computer. */
export function revokePortalGrant(): void {
  for (const mode of ['view', 'control'] as const) {
    try {
      unlinkSync(tokenPath(mode))
    } catch {
      /* already gone */
    }
  }
  kdePermission('screencast', false)
  kdePermission('remote-desktop', false)
}
