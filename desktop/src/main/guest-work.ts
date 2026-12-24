/**
 * Guest work on this computer (R920, R921): ask Loki for a job a guest sent,
 * run it in the sealed room (guest/seal.ts), and say how it goes.
 *
 * It asks for its own account and its own machine id only, and only after the
 * owner let guests in and every way out of the room was tried here and found
 * shut (guest/escapes.ts). Each report asks again whether the job may go on;
 * when Loki does not answer for a minute the job is stopped, because the owner
 * may have ended the share and this computer could not hear it.
 */
import os from 'node:os'
import path from 'node:path'
import { APP_URL } from '@/config/brand'
import {
  DEAF_MS,
  GUEST_LIMITS,
  type JobReport,
  type JobReportAnswer,
  type RunnerAnswer,
  type RunnerAsk,
  type RunnerJob,
  type SealReport,
} from '@/lib/guest-work/contract'
import { redactedErrorText } from '@/lib/secret-redact'
import { packagesWork, tryEscapes } from './guest/escapes'
import { computerIdle } from './guest/idle'
import {
  findTools,
  haveImage,
  limitsFor,
  runSealed,
  sweepRooms,
  type Room,
  type SealedEnd,
  type SealLimits,
} from './guest/seal'
import { fetchSource } from './guest/source'
import { availableMb } from './machine-info'
import { machineId } from './machine-id'
import { loadToken } from './token-store'

const BASE_URL = (process.env.LOKI_WEB_URL || '').trim() || APP_URL
const ROUTE = `${BASE_URL}/api/machines/guest-work/runner`
const REPORT_EVERY_MS = 2_000
const RETRY_MS = 60_000
/** The seal is tested again at least this often. */
const TEST_AGAIN_MS = 24 * 60 * 60_000

let stopping: AbortController | null = null

const roomOf = (tool: Room['tool']): Room => ({
  tool,
  label: machineId(),
  base: path.join(os.homedir(), '.loki', 'guest'),
})

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal.aborted) return resolve()
    const done = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', done)
      resolve()
    }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done)
  })

/** What a guest would get right now, or null when there is no memory for it. */
const limitsNow = (): SealLimits | null =>
  limitsFor(
    { cpus: os.cpus().length, totalMb: os.totalmem() / 1024 ** 2, freeMb: availableMb() },
    GUEST_LIMITS,
  )

/** Get the sealed room and try every way out of it. */
async function testSeal(check: number): Promise<{ report: SealReport; room: Room | null }> {
  const no = (why: SealReport['why'], failed?: string[]) => ({
    report: { ready: false, check, why, ...(failed ? { failed } : {}), at: new Date().toISOString() },
    room: null,
  })
  if (process.platform !== 'linux') return no('system')
  // 4 GB, less what the system keeps for itself.
  if (os.totalmem() < 3.5 * 1024 ** 3) return no('memory')
  const { tools, off } = await findTools()
  if (tools.length === 0) return no(off ? 'tool-off' : 'no-tool')
  let last = no('check')
  for (const tool of tools) {
    const room = roomOf(tool)
    const image = await haveImage(tool)
    if (image !== 'yes') {
      last = no(image)
      continue
    }
    await sweepRooms(room)
    const tried = await tryEscapes(room)
    const open = tried.filter((t) => !t.shut)
    if (open.length === 0) {
      console.log(`[guest-work] ${tool}: ${tried.length} ways out tried, all shut`)
      const report: SealReport = {
        ready: true,
        check,
        tool,
        packages: await packagesWork(room),
        passed: tried.length,
        at: new Date().toISOString(),
      }
      return { report, room }
    }
    for (const t of open) console.warn(`[guest-work] ${tool}: ${t.id} is not shut: ${t.saw}`)
    last = no('check', open.map((t) => t.id).slice(0, 40))
  }
  return last
}

async function post<T>(url: string, token: string, body: unknown): Promise<T | number> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  })
  return res.ok ? ((await res.json()) as T) : res.status
}

/** How a finished job is told: `more` while text is still to be sent first. */
type Say = (end?: JobReport['end']) => Promise<'heard' | 'gone' | 'unheard'>

async function runJob(job: RunnerJob, room: Room, packages: boolean, quit: AbortSignal): Promise<void> {
  const stop = new AbortController()
  const quitNow = () => stop.abort()
  quit.addEventListener('abort', quitNow)
  let output = ''
  let have = 0
  let heardAt = Date.now()
  let gone = false
  const say: Say = async (end) => {
    const token = loadToken()
    if (!token) return 'unheard'
    const text = output.slice(have, have + GUEST_LIMITS.reportChars)
    const last = have + text.length === output.length
    const report: JobReport = {
      computer: machineId(),
      lease: job.lease,
      from: have,
      text,
      ...(end && last ? { end } : {}),
    }
    const answer = await post<JobReportAnswer>(`${ROUTE}/${job.id}`, token, report).catch(() => 0)
    if (typeof answer === 'number') {
      if (answer === 410) gone = true
      return gone ? 'gone' : 'unheard'
    }
    heardAt = Date.now()
    have = answer.have
    if (answer.stop) stop.abort()
    return 'heard'
  }

  let ended = false
  const beats = (async () => {
    while (!ended) {
      await pause(REPORT_EVERY_MS, stop.signal)
      if (ended || stop.signal.aborted) return
      await say()
      if (gone || Date.now() - heardAt > DEAF_MS) stop.abort()
    }
  })()

  const end = await (async (): Promise<SealedEnd> => {
    const failed = (reason: SealedEnd['reason']): SealedEnd =>
      stop.signal.aborted
        ? { state: 'stopped', exitCode: null, reason: 'closed' }
        : { state: 'failed', exitCode: null, reason }
    let archive: Buffer | undefined
    if (job.repo) {
      const source = await fetchSource(job.repo, job.ref, stop.signal)
      if (!source.ok) return failed(source.reason)
      archive = source.archive
    }
    const limits = limitsNow()
    if (!limits) return failed('memory')
    return runSealed(
      room,
      {
        command: job.command,
        archive,
        limits,
        door: packages ? { up: GUEST_LIMITS.uploadBytes, down: GUEST_LIMITS.downloadBytes } : null,
      },
      { output: (text) => (output += text), signal: stop.signal },
    )
  })()
  ended = true
  quit.removeEventListener('abort', quitNow)
  await beats
  // The rest of the output, then the end. What cannot be told is closed by the
  // server when the claim runs out.
  while (!gone && Date.now() - heardAt < DEAF_MS) {
    const last = output.length - have <= GUEST_LIMITS.reportChars
    const heard = await say(end)
    if (heard === 'heard' && last && have === output.length) return
    if (heard === 'unheard') await pause(REPORT_EVERY_MS, new AbortController().signal)
  }
}

async function loop(quit: AbortSignal, secondsAway: (() => number) | null): Promise<void> {
  let seal: SealReport | null = null
  let room: Room | null = null
  let swept = false
  while (!quit.aborted) {
    let next = RETRY_MS
    try {
      const token = loadToken()
      if (token) {
        const ask: RunnerAsk = {
          computer: machineId(),
          seal,
          idle: seal?.ready ? await computerIdle(secondsAway) : false,
          free: room !== null && limitsNow() !== null,
        }
        const answer = await post<RunnerAnswer>(ROUTE, token, ask)
        if (typeof answer !== 'number') {
          next = answer.nextMs
          const old = seal && Date.now() - Date.parse(seal.at) > TEST_AGAIN_MS
          if (answer.job && room) {
            console.log(`[guest-work] job ${answer.job.id}`)
            await runJob(answer.job, room, seal?.packages === true, quit)
            next = 0
          } else if (answer.check !== null && (old || seal?.check !== answer.check)) {
            ;({ report: seal, room } = await testSeal(answer.check))
            next = 0
          } else if (answer.check === null && !swept && room === null) {
            // Left by a run that was cut short while guests were on.
            swept = true
            for (const tool of (await findTools()).tools) await sweepRooms(roomOf(tool))
          }
        }
      }
    } catch (e) {
      console.warn('[guest-work]', redactedErrorText(e))
    }
    await pause(next, quit)
  }
}

/** Start asking. `secondsAway` is how long nobody touched the computer, where
 *  the desktop app can tell. */
export function startGuestWork(secondsAway: (() => number) | null = null): void {
  if (stopping) return
  stopping = new AbortController()
  void loop(stopping.signal, secondsAway)
}

export function stopGuestWork(): void {
  stopping?.abort()
  stopping = null
}
