/**
 * Persistent Per-Domain Browser Permission Vault for Loki Desktop.
 *
 * Governs what AI agents may do inside the user's real embedded browser tabs
 * (`persist:loki-browser`). Stored locally in Electron's userData folder so
 * your privacy rules stay on your machine.
 */
import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'

export type DomainPermission = 'allow' | 'read-only' | 'ask' | 'block'

export interface DomainRule {
  domain: string
  permission: DomainPermission
  updatedAt: string
}

const DEFAULT_ALLOW_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const DEFAULT_HUMAN_ONLY_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'id.apple.com',
  'signin.aws.amazon.com',
]

function rulesFile(): string {
  return join(app.getPath('userData'), 'browser-permissions.json')
}

export function normalizeDomain(urlOrHost: string): string {
  const raw = urlOrHost.trim()
  if (!raw) return ''
  try {
    const parsed = raw.includes('://') ? new URL(raw) : new URL(`https://${raw}`)
    return parsed.hostname.toLowerCase()
  } catch {
    return raw.toLowerCase().replace(/^https?:\/\//, '').split('/')[0] ?? ''
  }
}

function loadStore(): Record<string, DomainRule> {
  try {
    const file = rulesFile()
    if (!existsSync(file)) return {}
    const raw = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (!raw || typeof raw !== 'object') return {}
    return raw as Record<string, DomainRule>
  } catch {
    return {}
  }
}

function saveStore(store: Record<string, DomainRule>): void {
  try {
    const file = rulesFile()
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(store, null, 2), 'utf8')
  } catch (err) {
    console.warn('[desktop/browser-permissions] could not persist rules:', (err as Error).message)
  }
}

/** Resolve effective permission for a URL or hostname. */
export function getDomainPermission(urlOrHost: string): {
  domain: string
  permission: DomainPermission
  source: 'saved' | 'default'
} {
  const domain = normalizeDomain(urlOrHost)
  if (!domain) return { domain: '', permission: 'block', source: 'default' }

  const store = loadStore()
  const saved = store[domain]
  if (saved) return { domain, permission: saved.permission, source: 'saved' }

  if (DEFAULT_ALLOW_HOSTS.has(domain) || domain.endsWith('.localhost')) {
    return { domain, permission: 'allow', source: 'default' }
  }
  if (DEFAULT_HUMAN_ONLY_HOSTS.some((h) => domain === h || domain.endsWith(`.${h}`))) {
    return { domain, permission: 'block', source: 'default' }
  }
  return { domain, permission: 'ask', source: 'default' }
}

/** Save a per-domain rule and return the updated record. */
export function setDomainPermission(urlOrHost: string, permission: DomainPermission): DomainRule {
  const domain = normalizeDomain(urlOrHost)
  const store = loadStore()
  const rule: DomainRule = {
    domain,
    permission,
    updatedAt: new Date().toISOString(),
  }
  store[domain] = rule
  saveStore(store)
  return rule
}

/** List every user-saved domain rule, newest first. */
export function listDomainPermissions(): DomainRule[] {
  return Object.values(loadStore()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** Check whether an agent action (read vs write) is allowed under the domain rule. */
export function canAgentPerform(
  urlOrHost: string,
  access: 'read' | 'write',
): { allowed: true; domain: string; permission: DomainPermission } | { allowed: false; domain: string; permission: DomainPermission } {
  const { domain, permission } = getDomainPermission(urlOrHost)
  if (permission === 'allow') return { allowed: true, domain, permission }
  if (permission === 'read-only' && access === 'read') return { allowed: true, domain, permission }
  return { allowed: false, domain, permission }
}
