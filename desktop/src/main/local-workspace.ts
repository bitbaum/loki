/**
 * Read-only local git diff & file browser for Loki Desktop's right-pane
 * Diff and Files tabs.
 *
 * Security invariants:
 * - Every path is resolved against the validated repo root (`path.resolve`)
 *   and rejected if it escapes outside the repo.
 * - Uses `execFileSync('git', ...)` with fixed argument arrays (never shell
 *   interpolation).
 * - Output is capped at 64 KB so huge generated files never stall IPC.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ownFolderHere } from './own-folder'

const MAX_OUTPUT_BYTES = 64 * 1024
const SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.next',
  'dist',
  'out',
  '.turbo',
  'coverage',
  '.venv',
  'venv',
  '__pycache__',
])

export type LocalGitDiffResult = {
  ok: boolean
  repoPath: string
  branch: string
  statusLines: string[]
  diffStat: string
  diff: string
  truncated: boolean
  error?: string
}

export type LocalFileEntry = {
  name: string
  path: string
  kind: 'file' | 'dir'
}

export type LocalFilesListResult = {
  ok: boolean
  repoPath: string
  dir: string
  entries: LocalFileEntry[]
  error?: string
}

export type LocalFileReadResult = {
  ok: boolean
  path: string
  content: string
  truncated: boolean
  error?: string
}

function validateRepoRoot(raw: string): string | null {
  if (!raw || typeof raw !== 'string') return null
  const resolved = path.resolve(ownFolderHere(raw))
  try {
    const st = fs.statSync(resolved)
    if (!st.isDirectory()) return null
    const gitMarker = path.join(resolved, '.git')
    if (!fs.existsSync(gitMarker)) return null
    return resolved
  } catch {
    return null
  }
}

function safeResolveInside(repoRoot: string, rel: string): string | null {
  const cleaned = rel.replace(/^[/\\]+/, '')
  const target = path.resolve(repoRoot, cleaned)
  if (target === repoRoot) return target
  if (!target.startsWith(repoRoot + path.sep)) return null
  return target
}

function runGit(repoRoot: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 2 * 1024 * 1024,
    timeout: 8_000,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

export function getLocalGitDiff(repoPath: string): LocalGitDiffResult {
  const root = validateRepoRoot(repoPath)
  if (!root) {
    return {
      ok: false,
      repoPath,
      branch: '',
      statusLines: [],
      diffStat: '',
      diff: '',
      truncated: false,
      error: 'Not a valid local git repository.',
    }
  }
  try {
    const branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
    const statusRaw = runGit(root, ['status', '--short'])
    const statusLines = statusRaw
      .split('\n')
      .map((l) => l.trimEnd())
      .filter(Boolean)
      .slice(0, 120)
    const diffStat = runGit(root, ['diff', 'HEAD', '--stat']).trim()
    const rawDiff = runGit(root, ['diff', 'HEAD', '--no-color'])
    const truncated = Buffer.byteLength(rawDiff, 'utf8') > MAX_OUTPUT_BYTES
    const diff = truncated ? rawDiff.slice(0, MAX_OUTPUT_BYTES) : rawDiff
    return {
      ok: true,
      repoPath: root,
      branch,
      statusLines,
      diffStat,
      diff,
      truncated,
    }
  } catch (err) {
    return {
      ok: false,
      repoPath: root,
      branch: '',
      statusLines: [],
      diffStat: '',
      diff: '',
      truncated: false,
      error: err instanceof Error ? err.message : 'Failed to inspect git diff.',
    }
  }
}

export function listLocalFiles(repoPath: string, relDir = ''): LocalFilesListResult {
  const root = validateRepoRoot(repoPath)
  if (!root) {
    return {
      ok: false,
      repoPath,
      dir: '',
      entries: [],
      error: 'Not a valid local git repository.',
    }
  }
  const target = safeResolveInside(root, relDir)
  if (!target) {
    return { ok: false, repoPath: root, dir: '', entries: [], error: 'Path outside repository.' }
  }
  try {
    const dirents = fs.readdirSync(target, { withFileTypes: true })
    const entries: LocalFileEntry[] = []
    for (const d of dirents) {
      if (SKIP_DIRS.has(d.name)) continue
      if (d.isDirectory()) {
        entries.push({
          name: d.name,
          path: path.relative(root, path.join(target, d.name)).split(path.sep).join('/'),
          kind: 'dir',
        })
      } else if (d.isFile()) {
        entries.push({
          name: d.name,
          path: path.relative(root, path.join(target, d.name)).split(path.sep).join('/'),
          kind: 'file',
        })
      }
    }
    entries.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1
      return a.name.localeCompare(b.name)
    })
    return {
      ok: true,
      repoPath: root,
      dir: path.relative(root, target).split(path.sep).join('/'),
      entries: entries.slice(0, 300),
    }
  } catch (err) {
    return {
      ok: false,
      repoPath: root,
      dir: relDir,
      entries: [],
      error: err instanceof Error ? err.message : 'Could not read directory.',
    }
  }
}

export function readLocalFile(repoPath: string, relPath: string): LocalFileReadResult {
  const root = validateRepoRoot(repoPath)
  if (!root) {
    return { ok: false, path: relPath, content: '', truncated: false, error: 'Invalid repository.' }
  }
  const target = safeResolveInside(root, relPath)
  if (!target) {
    return { ok: false, path: relPath, content: '', truncated: false, error: 'Path outside repo.' }
  }
  try {
    const st = fs.statSync(target)
    if (!st.isFile()) {
      return { ok: false, path: relPath, content: '', truncated: false, error: 'Not a file.' }
    }
    const readLen = Math.min(st.size, MAX_OUTPUT_BYTES)
    const fd = fs.openSync(target, 'r')
    try {
      const buf = Buffer.alloc(readLen)
      fs.readSync(fd, buf, 0, readLen, 0)
      if (buf.includes(0)) {
        return {
          ok: false,
          path: relPath,
          content: '',
          truncated: false,
          error: 'Binary file cannot be previewed as text.',
        }
      }
      return {
        ok: true,
        path: relPath,
        content: buf.toString('utf8'),
        truncated: st.size > MAX_OUTPUT_BYTES,
      }
    } finally {
      fs.closeSync(fd)
    }
  } catch (err) {
    return {
      ok: false,
      path: relPath,
      content: '',
      truncated: false,
      error: err instanceof Error ? err.message : 'Could not read file.',
    }
  }
}
