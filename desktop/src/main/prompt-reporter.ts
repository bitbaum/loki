/**
 * Sends Loki every prompt the sessions on this machine were given, and the
 * commits they made (R138.1, R138.3). Read from the AI tools' own logs, so it
 * does not matter whether Loki started the session or how the prompt got in.
 *
 * Each log is read once, from its start, and then from where the last look
 * ended; that place is kept, so a restart neither misses nor repeats. Loki is
 * asked first whether a folder is one of the account's projects. What was
 * said anywhere else never leaves the machine, and secrets are hidden here
 * before anything is sent (lib/prompts/read).
 */
import { execFile } from 'node:child_process'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { APP_URL } from '@/config/brand'
import { lokiStateFile } from '@/lib/agent-execution/state-dir'
import {
  newPromptScan,
  promptLogOn,
  scanPromptLine,
  type PromptProgress,
  type PromptScan,
  type PromptTool,
  type RecordedPrompt,
} from '@/lib/prompts/read'
import { loadToken } from './token-store'

const BASE_URL = (process.env.LOKI_WEB_URL || '').trim() || APP_URL
/** A prompt is on the project's page within ten seconds. */
const LOOK_MS = 5_000
const READ_MAX = 8 * 1024 * 1024
/** One line longer than this is an attached file, not a prompt. */
const LINE_MAX = 64 * 1024 * 1024
const ASK_AGAIN_MS = 60 * 60_000
const COMMITS_EVERY_MS = 60_000
const COMMITS_KEPT = 300
const PROMPTS_PER_POST = 40

type LogState = { offset: number; scan: PromptScan }
type FolderState = { mine: boolean; askedAt: number; commitsAt?: number; newest?: string }
type State = { logs: Record<string, LogState>; folders: Record<string, FolderState> }

type Body = {
  folders?: string[]
  prompts?: RecordedPrompt[]
  progress?: PromptProgress[]
  commits?: object[]
}
export type SendPrompts = (body: Body) => Promise<{ known: string[] } | null>

const send: SendPrompts = async (body) => {
  const token = loadToken()
  if (!token) return null
  try {
    const res = await fetch(`${BASE_URL}/api/control/prompts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ machine: os.hostname().slice(0, 120), ...body }),
      signal: AbortSignal.timeout(20_000),
    })
    return res.ok ? ((await res.json()) as { known: string[] }) : null
  } catch {
    return null
  }
}

async function logsUnder(dir: string, depth: number, name: RegExp): Promise<string[]> {
  const out: string[] = []
  for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
    const full = path.join(dir, e.name)
    if (e.isDirectory() && depth > 0) out.push(...(await logsUnder(full, depth - 1, name)))
    else if (e.isFile() && name.test(e.name)) out.push(full)
  }
  return out
}

/** The complete lines after `offset`, and where the next look starts. */
async function linesAfter(
  file: string,
  offset: number,
  size: number,
): Promise<{ lines: string[]; next: number }> {
  const fh = await fs.open(file, 'r')
  try {
    for (let want = READ_MAX; ; want *= 2) {
      const buf = Buffer.alloc(Math.min(want, size - offset))
      const { bytesRead } = await fh.read(buf, 0, buf.length, offset)
      const end = buf.subarray(0, bytesRead).lastIndexOf(10)
      if (end >= 0)
        return { lines: buf.subarray(0, end).toString('utf8').split('\n'), next: offset + end + 1 }
      if (offset + bytesRead >= size) return { lines: [], next: offset } // still being written
      if (want >= LINE_MAX) return { lines: [], next: offset + bytesRead }
    }
  } finally {
    await fh.close()
  }
}

const git = (folder: string, args: string[]): Promise<string> =>
  new Promise((resolve) => {
    execFile('git', ['-C', folder, ...args], { timeout: 10_000, maxBuffer: 4_000_000 }, (e, out) =>
      resolve(e ? '' : String(out)),
    )
  })

const FIELDS = [
  '%H',
  '%cI',
  '%gs',
  '%s',
  '%(trailers:key=PRD,valueonly,separator=%x2C)',
  '%(trailers:key=Prompt,valueonly,separator=%x2C)',
].join('%x1f')

/** The commits made in this folder: its own reflog, so nobody else's. */
export async function commitsMadeIn(folder: string, after?: string): Promise<{
  commits: object[]
  newest?: string
}> {
  const branch = (await git(folder, ['branch', '--show-current'])).trim() || null
  const rows = (await git(folder, ['log', '-g', `-n${COMMITS_KEPT}`, `--format=${FIELDS}`, 'HEAD']))
    .split('\n')
    .map((l) => l.split('\x1f'))
    .filter((f) => f.length === 6 && /^commit(?! \(merge\))/.test(f[2]!))
  const seen = new Set<string>()
  const commits: object[] = []
  for (const [sha, at, , subject, prd, prompt] of rows as string[][]) {
    if (sha === after) break
    if (seen.has(sha!)) continue
    seen.add(sha!)
    commits.push({
      sha,
      at,
      subject: subject!.slice(0, 500),
      folder,
      branch,
      prd: prd!.slice(0, 600),
      prompt: prompt!.slice(0, 600),
    })
  }
  return { commits, newest: rows[0]?.[0] ?? after }
}

/**
 * The last thing somebody asked of a session in this folder, with the commits
 * made since: what a session brought back goes on from (R138.6). Loki's own
 * notes are not what was asked.
 */
export async function lastAskedIn(
  folder: string,
  home = os.homedir(),
): Promise<{ text: string; at: string; since: string[] } | null> {
  const own = path.join(home, '.claude', 'projects', folder.replace(/[^a-zA-Z0-9]/g, '-'))
  const newest = async (files: string[], n: number) =>
    (
      await Promise.all(
        files.map(async (f) => ({ f, s: await fs.stat(f).catch(() => null) })),
      )
    )
      .filter((x) => x.s)
      .sort((a, b) => b.s!.mtimeMs - a.s!.mtimeMs)
      .slice(0, n)
      .map((x) => ({ file: x.f, size: x.s!.size }))
  const logs = [
    ...(await newest(await logsUnder(own, 0, /\.jsonl$/), 2)).map((l) => ({
      ...l,
      tool: 'claude' as const,
    })),
    ...(
      await newest(
        await logsUnder(path.join(home, '.codex', 'sessions'), 3, /^rollout-.*\.jsonl$/),
        6,
      )
    ).map((l) => ({ ...l, tool: 'codex' as const })),
  ]
  let last: RecordedPrompt | null = null
  for (const { file, size, tool } of logs) {
    const scan = newPromptScan(tool)
    let offset = 0
    while (offset < size) {
      const piece = await linesAfter(file, offset, size).catch(() => null)
      if (!piece || piece.next === offset) break
      offset = piece.next
      for (const line of piece.lines) {
        const p = scanPromptLine(scan, line)
        if (p && p.folder === folder && p.sender !== 'loki' && (!last || p.at >= last.at)) last = p
      }
      // Another folder's session: not worth the rest of its log.
      if (scan.folder && scan.folder !== folder) break
    }
  }
  if (!last) return null
  const { text, at } = last
  const { commits } = await commitsMadeIn(folder)
  return {
    text,
    at,
    since: (commits as { at: string; subject: string }[])
      .filter((c) => Date.parse(c.at) >= Date.parse(at))
      .map((c) => c.subject),
  }
}

export class PromptReporter {
  private state: State | null = null
  constructor(
    private readonly home: string,
    private readonly file: string,
    private readonly post: SendPrompts,
  ) {}

  private async load(): Promise<State> {
    this.state ??= await fs
      .readFile(this.file, 'utf8')
      .then((t) => JSON.parse(t) as State)
      .catch(() => ({ logs: {}, folders: {} }))
    return this.state!
  }

  private async save(): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true })
    await fs.writeFile(`${this.file}.tmp`, JSON.stringify(this.state))
    await fs.rename(`${this.file}.tmp`, this.file)
  }

  private async isMine(folder: string, now: number): Promise<boolean | null> {
    const { folders } = await this.load()
    const had = folders[folder]
    if (had) return had.mine
    const answer = await this.post({ folders: [folder] })
    if (!answer) return null
    folders[folder] = { mine: answer.known.includes(folder), askedAt: now }
    return folders[folder].mine
  }

  /** A folder that became a project since: its logs are read from the start. */
  private async askAgain(now: number): Promise<boolean> {
    const { folders, logs } = await this.load()
    const due = Object.keys(folders)
      .filter((f) => !folders[f]!.mine && now - folders[f]!.askedAt >= ASK_AGAIN_MS)
      .slice(0, 200)
    if (!due.length) return false
    const answer = await this.post({ folders: due })
    if (!answer) return false
    for (const f of due) folders[f] = { mine: answer.known.includes(f), askedAt: now }
    for (const [file, log] of Object.entries(logs))
      if (log.scan.folder && answer.known.includes(log.scan.folder)) delete logs[file]
    return true
  }

  /** One look at every log. True when there is more to read at once. */
  async look(now = Date.now()): Promise<boolean> {
    const state = await this.load()
    const logs: [string, PromptTool][] = [
      ...(await logsUnder(path.join(this.home, '.claude', 'projects'), 1, /\.jsonl$/)).map(
        (f): [string, PromptTool] => [f, 'claude'],
      ),
      ...(await logsUnder(path.join(this.home, '.codex', 'sessions'), 3, /^rollout-.*\.jsonl$/)).map(
        (f): [string, PromptTool] => [f, 'codex'],
      ),
    ]
    let changed = await this.askAgain(now)
    let read = 0
    for (const [file, tool] of logs) {
      const size = await fs.stat(file).then((s) => s.size, () => 0)
      const was = state.logs[file]
      const offset = was && was.offset <= size ? was.offset : 0
      if (size <= offset) continue
      if (read >= READ_MAX) {
        if (changed) await this.save()
        return true
      }
      const scan: PromptScan = offset && was ? structuredClone(was.scan) : newPromptScan(tool)
      // A log this user may not open says nothing, and must not hide the rest.
      const piece = await linesAfter(file, offset, size).catch(() => null)
      if (!piece || piece.next === offset) continue
      const { lines, next } = piece
      read += next - offset
      const prompts: RecordedPrompt[] = []
      const progress = new Map<string, PromptProgress>()
      for (const line of lines) {
        const prompt = scanPromptLine(scan, line)
        if (prompt) prompts.push(prompt)
        if (scan.current?.lastAt) progress.set(scan.current.key, { ...scan.current })
      }
      const mine = scan.folder ? await this.isMine(scan.folder, now) : false
      // Loki did not answer: this piece is read again at the next look.
      if (mine === null) break
      if (mine && !(await this.sendAll(prompts, [...progress.values()]))) break
      state.logs[file] = { offset: next, scan }
      changed = true
    }
    if (await this.commits(now)) changed = true
    if (changed) await this.save()
    return false
  }

  private async sendAll(prompts: RecordedPrompt[], progress: PromptProgress[]): Promise<boolean> {
    for (let i = 0; i < prompts.length; i += PROMPTS_PER_POST)
      if (!(await this.post({ prompts: prompts.slice(i, i + PROMPTS_PER_POST) }))) return false
    for (let i = 0; i < progress.length; i += 100)
      if (!(await this.post({ progress: progress.slice(i, i + 100) }))) return false
    return true
  }

  private async commits(now: number): Promise<boolean> {
    let changed = false
    for (const [folder, f] of Object.entries((await this.load()).folders)) {
      if (!f.mine || now - (f.commitsAt ?? 0) < COMMITS_EVERY_MS) continue
      f.commitsAt = now
      if (!(await fs.stat(folder).catch(() => null))) continue
      const { commits, newest } = await commitsMadeIn(folder, f.newest)
      if (commits.length && !(await this.post({ commits }))) continue
      if (newest !== f.newest) changed = true
      f.newest = newest
    }
    return changed
  }
}

let timer: NodeJS.Timeout | null = null

export function startPromptReporter(): void {
  if (timer || !promptLogOn()) return
  const reporter = new PromptReporter(os.homedir(), lokiStateFile('prompt-log.json'), send)
  let running = false
  timer = setInterval(() => {
    if (running || !loadToken()) return
    running = true
    void (async () => {
      while (await reporter.look()) await new Promise((r) => setTimeout(r, 250))
    })()
      .catch((e: unknown) =>
        console.warn(`[prompts] ${e instanceof Error ? e.message : String(e)}`),
      )
      .finally(() => {
        running = false
      })
  }, LOOK_MS)
  timer.unref?.()
}
