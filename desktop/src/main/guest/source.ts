/**
 * The files of a public repository, as one compressed archive in memory. They
 * are fetched as bytes and never opened on this side: no git runs here, so no
 * hook, submodule, filter or setting of the repository can, and unpacking
 * happens inside the seal. No cookie, password or key goes with the request.
 */
import { REPO_HOSTS, GUEST_LIMITS, archiveUrl, isGuestRef, parseGuestRepo } from '@/lib/guest-work/contract'

const FETCH_MS = 120_000
const HOSTS: readonly string[] = [...REPO_HOSTS, 'codeload.github.com']

export type Source = { ok: true; archive: Buffer } | { ok: false; reason: 'repository' | 'repository-size' }

export async function fetchSource(
  repo: string,
  ref: string | null,
  signal: AbortSignal,
  get: typeof fetch = fetch,
  limit: number = GUEST_LIMITS.sourceBytes,
): Promise<Source> {
  const none = { ok: false, reason: 'repository' } as const
  // Checked again here: this side does not take the server's word for an address.
  const known = parseGuestRepo(repo)
  if (!known || (ref !== null && !isGuestRef(ref))) return none
  const within = AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)])
  let url = new URL(archiveUrl(known, ref))
  try {
    for (let hop = 0; hop < 4; hop++) {
      if (url.protocol !== 'https:' || url.port || !HOSTS.includes(url.hostname)) return none
      const res = await get(url, {
        redirect: 'manual',
        credentials: 'omit',
        signal: within,
        headers: { 'user-agent': 'loki-guest-work', accept: '*/*' },
      })
      const next = res.status >= 300 && res.status < 400 ? res.headers.get('location') : null
      if (next) {
        await res.body?.cancel()
        url = new URL(next, url)
        continue
      }
      if (!res.ok || !res.body) return none
      const parts: Uint8Array[] = []
      let size = 0
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length
        if (size > limit) return { ok: false, reason: 'repository-size' }
        parts.push(part)
      }
      return { ok: true, archive: Buffer.concat(parts) }
    }
  } catch {
    // Not reachable, or stopped.
  }
  return none
}
