/**
 * Read a session's conversation from the CLI's own log file, on demand.
 *
 * The live conversation view streams a session's log only while somebody is
 * looking at it, and keeps it in the cloud's memory. A finished run therefore
 * had no transcript at all (`transcript: null`). This reads the file where the
 * CLI wrote it, so the answer is the same with no viewer attached and after
 * the screen is gone, for as long as the folder is on this builder.
 *
 * The text is parsed and secrets-filtered here (lib/session-transcript) and
 * never logged.
 */
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  codexRolloutCwd,
  transcriptItemsFor,
  transcriptLocation,
  type TranscriptProvider,
  type TranscriptReadResult,
} from '@/lib/session-transcript'
import { isTranscriptProvider } from '@/lib/transcript-providers'
import { newestWorktreeOf } from '@/lib/agent-execution/worktree-workspace'
import { newestLog } from './transcript-streamer'
import { ptyAgentForTab, ptyDirForTab } from './pty-runtime'

/** Enough of the file's end for a few hundred items; a log can be 50 MB. */
const TAIL_BYTES = 768 * 1024
/** Codex keeps one file per session for every project: look at the newest few. */
const CODEX_FILES_SCANNED = 60
/** Its first line names the folder, and carries Codex's own instructions too:
 *  29 KB in 0.174. Read up to this much of it. */
const CODEX_FIRST_LINE_MAX = 512 * 1024
const CODEX_FIRST_LINE_STEP = 64 * 1024

async function firstLine(fh: fs.FileHandle): Promise<string> {
  const parts: Buffer[] = []
  for (let at = 0; at < CODEX_FIRST_LINE_MAX; ) {
    const buf = Buffer.alloc(CODEX_FIRST_LINE_STEP)
    const { bytesRead } = await fh.read(buf, 0, buf.length, at)
    const read = buf.subarray(0, bytesRead)
    const end = read.indexOf(10)
    parts.push(end >= 0 ? read.subarray(0, end) : read)
    if (end >= 0 || bytesRead < buf.length) break
    at += bytesRead
  }
  return Buffer.concat(parts).toString('utf8')
}

async function tail(file: string): Promise<string> {
  const fh = await fs.open(file, 'r')
  try {
    const { size } = await fh.stat()
    const start = Math.max(0, size - TAIL_BYTES)
    const buf = Buffer.alloc(size - start)
    await fh.read(buf, 0, buf.length, start)
    const text = buf.toString('utf8')
    // A tail that starts mid-line: drop the cut line.
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text
  } finally {
    await fh.close()
  }
}

async function newestIn(dir: string, keep: (name: string) => boolean): Promise<string | null> {
  const names = (await fs.readdir(dir).catch(() => [] as string[])).filter(keep)
  let best: { file: string; mtime: number } | null = null
  for (const name of names) {
    const file = path.join(dir, name)
    const st = await fs.stat(file).catch(() => null)
    if (st?.isFile() && (!best || st.mtimeMs > best.mtime)) best = { file, mtime: st.mtimeMs }
  }
  return best?.file ?? null
}

/** Codex's newest rollout recorded in `cwd` (its first line names the folder). */
export async function codexLog(cwd: string, home: string): Promise<string | null> {
  const root = path.join(home, '.codex', 'sessions')
  const files: { file: string; mtime: number }[] = []
  const walk = async (dir: string, depth: number): Promise<void> => {
    for (const entry of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory() && depth < 3) await walk(full, depth + 1)
      else if (entry.isFile() && /^rollout-.*\.jsonl$/.test(entry.name)) {
        const st = await fs.stat(full).catch(() => null)
        if (st) files.push({ file: full, mtime: st.mtimeMs })
      }
    }
  }
  await walk(root, 0)
  files.sort((a, b) => b.mtime - a.mtime)
  for (const { file } of files.slice(0, CODEX_FILES_SCANNED)) {
    const fh = await fs.open(file, 'r').catch(() => null)
    if (!fh) continue
    try {
      if (codexRolloutCwd(await firstLine(fh)) === cwd) return file
    } finally {
      await fh.close()
    }
  }
  return null
}

/** Gemini's newest chat file for `cwd` (its project hash is the folder's sha256). */
export function geminiProjectHash(cwd: string): string {
  return crypto.createHash('sha256').update(cwd).digest('hex')
}

const ANTIGRAVITY_BRAINS_SCANNED = 25

/** Antigravity CLI keeps transcripts under `~/.gemini/antigravity-cli/brain/<uuid>/.system_generated/logs/transcript.jsonl`. */
async function antigravityLog(cwd: string, home: string): Promise<string | null> {
  const root = path.join(home, '.gemini', 'antigravity-cli', 'brain')
  const entries = await fs.readdir(root, { withFileTypes: true }).catch(() => [])
  const candidates: Array<{ file: string; mtime: number }> = []
  for (const e of entries) {
    if (!e.isDirectory() || !/^[0-9a-f-]{8,64}$/i.test(e.name)) continue
    const file = path.join(root, e.name, '.system_generated', 'logs', 'transcript.jsonl')
    const st = await fs.stat(file).catch(() => null)
    if (st?.isFile()) candidates.push({ file, mtime: st.mtimeMs })
  }
  candidates.sort((a, b) => b.mtime - a.mtime)
  const norm = cwd.replace(/\/+$/, '')
  for (const { file } of candidates.slice(0, ANTIGRAVITY_BRAINS_SCANNED)) {
    const sample = await tail(file).catch(() => '')
    if (sample.includes(norm)) return file
  }
  return null
}

async function geminiLog(cwd: string, home: string): Promise<string | null> {
  const agy = await antigravityLog(cwd, home)
  if (agy) return agy
  const chats = path.join(home, '.gemini', 'tmp', geminiProjectHash(cwd), 'chats')
  return newestIn(chats, (n) => n.endsWith('.json') || n.endsWith('.jsonl'))
}

/** The newest Antigravity or legacy Gemini session id recorded in `cwd`, for `--resume <id>`. */
export async function newestGeminiSessionId(
  cwd: string,
  home: string = os.homedir(),
): Promise<string | null> {
  const file = await geminiLog(cwd, home)
  if (!file) return null
  const brainMatch = file.match(/antigravity-cli[/\\]brain[/\\]([0-9a-f-]{8,64})[/\\]/i)
  if (brainMatch?.[1]) return brainMatch[1]
  try {
    const doc = JSON.parse(await fs.readFile(file, 'utf8')) as { sessionId?: unknown }
    if (typeof doc.sessionId === 'string' && /^[0-9a-f-]{8,64}$/i.test(doc.sessionId)) {
      return doc.sessionId
    }
  } catch {
    // A line-per-record file: the id is in the name.
  }
  return path.basename(file).match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0] ?? null
}

/** Cursor and Grok keep a folder per session under the project's: the newest. */
async function folderPerSessionLog(
  provider: 'cursor' | 'grok',
  cwd: string,
  home: string,
): Promise<string | null> {
  const [root, file] = path.join(home, transcriptLocation(provider, { cwd })).split(`${path.sep}*${path.sep}`)
  let best: { file: string; mtime: number } | null = null
  for (const id of await fs.readdir(root!).catch(() => [] as string[])) {
    const full = path.join(root!, id, file!.replace('*', id))
    const st = await fs.stat(full).catch(() => null)
    if (st?.isFile() && (!best || st.mtimeMs > best.mtime)) best = { file: full, mtime: st.mtimeMs }
  }
  return best?.file ?? null
}

/** Its id, for `cursor-agent --resume <id>` and `grok --resume <id>`. */
export async function newestFolderSessionId(
  provider: 'cursor' | 'grok',
  cwd: string,
  home: string = os.homedir(),
): Promise<string | null> {
  const file = await folderPerSessionLog(provider, cwd, home)
  const id = file ? path.basename(path.dirname(file)) : ''
  return /^[0-9a-f-]{8,64}$/i.test(id) ? id : null
}

/**
 * The folder a tab's session ran in: where its live agent was launched, else
 * the tab's newest worktree (an ended lane's is still on disk), else the
 * folder the cloud named, when it is on this machine.
 */
export async function transcriptFolderFor(tab: string, hintDir?: string): Promise<string | null> {
  const live = ptyDirForTab(tab)
  if (live) return live
  const worktree = newestWorktreeOf(tab)
  if (worktree) return worktree
  if (hintDir && (await fs.stat(hintDir).then((s) => s.isDirectory(), () => false))) return hintDir
  return null
}

/** One Claude conversation by its id, whichever folder it was started in. */
async function claudeLogById(sessionId: string, home: string): Promise<string | null> {
  if (!/^[0-9a-f-]{8,64}$/i.test(sessionId)) return null
  const root = path.join(home, '.claude', 'projects')
  for (const slug of await fs.readdir(root).catch(() => [] as string[])) {
    const file = path.join(root, slug, `${sessionId}.jsonl`)
    if (await fs.stat(file).then((s) => s.isFile(), () => false)) return file
  }
  return null
}

export async function readSessionTranscript(input: {
  tab: string
  last: number
  provider?: TranscriptProvider
  dir?: string
  /** This very conversation, for a session started outside Loki (R29). */
  sessionId?: string
  home?: string
}): Promise<TranscriptReadResult> {
  const home = input.home ?? os.homedir()
  const liveAgent = ptyAgentForTab(input.tab)
  const provider: TranscriptProvider =
    input.provider ?? (isTranscriptProvider(liveAgent) ? liveAgent : 'claude')
  const folder = await transcriptFolderFor(input.tab, input.dir)
  const empty: TranscriptReadResult = { kind: 'transcript', provider, sessionId: null, folder, items: [] }
  const byId =
    provider === 'claude' && input.sessionId ? await claudeLogById(input.sessionId, home) : null
  if (!folder && !byId) return empty
  const file =
    byId ??
    (!folder
      ? null
      : provider === 'codex'
      ? await codexLog(folder, home)
      : provider === 'gemini'
        ? await geminiLog(folder, home)
        : provider === 'cursor' || provider === 'grok'
          ? await folderPerSessionLog(provider, folder, home)
        : ((await newestLog(folder))?.file ?? null))
  if (!file) return empty
  const text = await tail(file)
  // Grok names the folder after the session, not the file.
  const name = path.basename(provider === 'grok' ? path.dirname(file) : file).replace(/\.jsonl?$/, '')
  const sessionId = provider === 'claude' ? name : (name.match(/[0-9a-f]{8}-[0-9a-f-]{27}/i)?.[0] ?? null)
  return { ...empty, sessionId, items: transcriptItemsFor(provider, text, input.last) }
}
