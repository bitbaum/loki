/**
 * Start the site-review browser worker as a process on this machine (R134 1a).
 * No AI tool and no Loki Desktop window are required.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type ReviewRunPayload = {
  reviewId: string
  endpoint: string
  token: string
  source: string
}

function workerFile(): string | null {
  const roots = [
    process.cwd(),
    join(process.cwd(), '..'),
    '/opt/loki/app',
    '/opt/loki/runner',
  ]
  for (const root of roots) {
    const built = join(root, 'public', 'inspection-worker.mjs')
    if (existsSync(built)) return built
    const src = join(root, 'scripts', 'inspection-worker.ts')
    if (existsSync(src)) return src
  }
  return null
}

async function downloadWorker(source: string, dest: string): Promise<void> {
  const response = await fetch(source, { signal: AbortSignal.timeout(20000) })
  if (!response.ok) throw new Error(`The review worker could not be downloaded (${response.status}).`)
  const body = Buffer.from(await response.arrayBuffer())
  writeFileSync(dest, body, { mode: 0o700 })
}

async function reportFailed(payload: ReviewRunPayload, text: string): Promise<void> {
  const workerId = crypto.randomUUID()
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${payload.token}`,
    'X-Review-Worker': workerId,
  }
  await fetch(payload.endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ kind: 'checkpoint', workerId }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => undefined)
  await fetch(payload.endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify({ kind: 'failed', text }),
    signal: AbortSignal.timeout(15000),
  }).catch(() => undefined)
}

export async function startReviewWorker(payload: ReviewRunPayload): Promise<void> {
  const dir = join(tmpdir(), `loki-review-${payload.reviewId}`)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const configPath = join(dir, 'config.json')
  writeFileSync(
    configPath,
    JSON.stringify({ endpoint: payload.endpoint, token: payload.token }),
    { mode: 0o600 },
  )

  let worker = workerFile()
  if (!worker) {
    worker = join(dir, 'inspection-worker.mjs')
    try {
      await downloadWorker(payload.source, worker)
    } catch (error) {
      const text =
        error instanceof Error
          ? error.message
          : 'The review worker is missing on this machine and could not be downloaded.'
      await reportFailed(payload, text)
      throw new Error(text)
    }
  }

  const nodePath = [
    join(process.cwd(), 'node_modules'),
    '/opt/loki/app/node_modules',
    process.env.NODE_PATH ?? '',
  ]
    .filter(Boolean)
    .join(':')

  const isTs = worker.endsWith('.ts')
  const child = spawn(
    isTs ? 'npx' : process.execPath,
    isTs ? ['tsx', worker, configPath] : [worker, configPath],
    {
      detached: true,
      stdio: 'ignore',
      env: { ...process.env, NODE_PATH: nodePath },
    },
  )
  child.unref()
  if (!child.pid) {
    const text = 'The review browser process did not start.'
    await reportFailed(payload, text)
    throw new Error(text)
  }
}
