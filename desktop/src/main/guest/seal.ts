/**
 * The sealed room a guest's job runs in (R921): one throw-away container per
 * job, made by rootless Podman, else by Docker, on the owner's computer.
 *
 * What it has: an empty Linux room with a read-only system, a small room for
 * files that lives in memory, its own share of processor and memory, and, when
 * the owner's computer allows it, one door to package stores (door.ts).
 * What it has not: a network, a folder of the owner, a privilege, a device,
 * the container tool itself, or anything of this program's environment.
 *
 * Files are kept in memory on purpose. The size of a memory room is a hard
 * limit the kernel keeps, a folder on disk has none without the owner's
 * password; and nothing a guest wrote is ever on the owner's disk, so there is
 * nothing to follow a link into and nothing to clean up.
 *
 * What was asked for is not trusted: the finished container is read back
 * (sealProblems) and is started only when every part of the seal is there.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { GuestJobReason } from '@/lib/guest-work/contract'
import { quietExec } from '@/lib/quiet-exec'
import { packageDoor, type DoorOptions } from './door'

/** Node.js 22 on Debian 12, the official image, with Python, Git and a compiler.
 *  Named by its content, so it is the one that was tested or none at all. */
export const ROOM_IMAGE =
  'docker.io/library/node@sha256:9e8b1147e80ab337b0f2f41bfac690fea276ca07260da6131096cee403152d63'

export type Tool = 'podman' | 'docker'
/** `label` marks this runner's own containers, `base` holds a folder per job. */
export type Room = { tool: Tool; label: string; base: string }

export type SealLimits = {
  cpus: number
  memoryMb: number
  /** Room for files, taken from the memory above. */
  filesMb: number
  pids: number
  seconds: number
  outputChars: number
}

export type SealedJob = {
  command: string
  /** A .tar.gz whose one top folder becomes the job's folder. */
  archive?: Buffer
  limits: SealLimits
  door?: DoorOptions | null
}

export type SealedEnd = {
  state: 'done' | 'failed' | 'stopped'
  exitCode: number | null
  reason: GuestJobReason
}

const LABEL = 'loki.guest'
/** "nobody": a user that owns nothing in the room and nothing outside it. */
const NOBODY = '65534:65534'
const DOOR_PORT = 3128
const PROXY = `http://127.0.0.1:${DOOR_PORT}`

/** Inside: hand the loopback port on to the door's socket. It decides nothing. */
const FORWARD = `const n=require('net');n.createServer(c=>{const s=n.connect('/door/s');const e=()=>{c.destroy();s.destroy()};c.on('error',e);s.on('error',e);c.pipe(s).pipe(c)}).listen(${DOOR_PORT},'127.0.0.1')`

/** Inside: the image has Python and no pip. This one fetches a pip named by its
 *  content on first use, through the door like every other package. */
const PIP = `#!/bin/bash
set -e
pip="$HOME/pip.whl"
if [ ! -s "$pip" ]; then
  curl -sSf -o "$pip.part" https://files.pythonhosted.org/packages/81/58/267b69da183283de67d6f1567dca30b7725f556a5a96451a096e426097e4/pip-26.3.1-py3-none-any.whl
  echo "5a08f47025d7d2502ca1434017098ba9ad26ab253cbfde8065aa4accc0d22afb  $pip.part" | sha256sum --check --quiet
  mv "$pip.part" "$pip"
fi
exec python3 "$pip/pip" "$@"
`

/** Inside: unpack what comes in, then become the guest's command. */
const ENTER = `set -o pipefail
mkdir -p /job/home /job/work && cd /job/work || exit 125
if [ "$2" = door ]; then
  node -e "$3" </dev/null >/dev/null 2>&1 &
  mkdir -p /job/home/bin && printf %s "$5" > /job/home/bin/pip && chmod +x /job/home/bin/pip && ln -s pip /job/home/bin/pip3
  for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/${DOOR_PORT}) 2>/dev/null && break; sleep 0.1; done
fi
if [ "$4" = files ]; then
  read -r size && head -c "$size" | tar -xz --strip-components=1 --no-same-owner --no-same-permissions || { echo "The repository could not be unpacked."; exit 125; }
fi
export PATH="/job/home/bin:/job/home/.local/bin:$PATH"
exec bash -c "$1" </dev/null`

const ENV: Record<string, string> = {
  HOME: '/job/home',
  CI: 'true',
  TERM: 'dumb',
  LANG: 'C.UTF-8',
  NO_UPDATE_NOTIFIER: '1',
  // The system is read-only, so Python packages go to the job's own home.
  PIP_USER: '1',
  PIP_BREAK_SYSTEM_PACKAGES: '1',
  PIP_DISABLE_PIP_VERSION_CHECK: '1',
}
/** All said out loud, empty or not: Docker otherwise fills in the owner's own
 *  proxy from their settings, with its password. */
const PROXY_NAMES = ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'FTP_PROXY']
const envFor = (door: boolean): Record<string, string> => {
  const env: Record<string, string> = { ...ENV }
  for (const name of PROXY_NAMES) {
    const value = door && name !== 'FTP_PROXY' ? PROXY : ''
    env[name] = value
    env[name.toLowerCase()] = value
  }
  env.NO_PROXY = env.no_proxy = door ? 'localhost,127.0.0.1,::1' : ''
  return env
}
/** What the image and the tools themselves set. */
const OTHER_ENV = new Set(['PATH', 'NODE_VERSION', 'YARN_VERSION', 'HOSTNAME', 'container'])

type Filter = {
  syscalls?: { names?: string[]; action?: string; [more: string]: unknown }[]
  [more: string]: unknown
}
/** Calls that open a new space with powers of its own, or a part of the kernel
 *  known for holes. Docker's own filter refuses them to an ordinary user;
 *  Podman's lets several through. */
const REFUSED_CALLS = new Set(
  `unshare setns mount umount umount2 pivot_root open_tree move_mount fsopen fsconfig fsmount fspick
   mount_setattr bpf perf_event_open userfaultfd io_uring_setup io_uring_enter io_uring_register
   keyctl add_key request_key clone clone3`.split(/\s+/),
)
/** The flags with which clone makes a new space (CLONE_NEW...). */
const NEW_SPACES = 0x7e020000

/** Podman's system call filter, made as strict as Docker's. */
export function stricterFilter(filter: Filter): Filter {
  const errno = { action: 'SCMP_ACT_ERRNO' }
  return {
    ...filter,
    syscalls: [
      ...(filter.syscalls ?? []).map((rule) => ({
        ...rule,
        names: (rule.names ?? []).filter((n) => !REFUSED_CALLS.has(n)),
      })).filter((rule) => rule.names.length > 0),
      {
        names: ['clone'],
        action: 'SCMP_ACT_ALLOW',
        args: [{ index: 0, value: NEW_SPACES, valueTwo: 0, op: 'SCMP_CMP_MASKED_EQ' }],
      },
      // "Not there" (38), so that programs fall back to clone.
      { names: ['clone3'], ...errno, errnoRet: 38 },
    ],
  }
}

/** Write the stricter filter beside the job; without one no job starts. */
async function filterFor(room: Room, dir: string): Promise<string | null> {
  if (room.tool !== 'podman') return null
  const at = await ask(room, ['info', '--format', '{{.Host.Security.SECCOMPProfilePath}}'])
  const own = JSON.parse(fs.readFileSync(at.stdout.trim(), 'utf8')) as Filter
  if (own.defaultAction !== 'SCMP_ACT_ERRNO') throw new Error('Podman has no system call filter')
  const file = path.join(dir, 'filter.json')
  fs.writeFileSync(file, JSON.stringify(stricterFilter(own)))
  return file
}

export function createArgs(
  room: Room,
  name: string,
  dir: string,
  job: SealedJob,
  filter: string | null = null,
): string[] {
  const { limits } = job
  const files = 'rw,nosuid,nodev,exec,mode=1777'
  const tmpMb = Math.max(16, Math.floor(limits.filesMb / 8))
  return [
    'create',
    '--interactive',
    '--pull=never',
    `--name=${name}`,
    `--label=${LABEL}=${room.label}`,
    '--network=none',
    '--cap-drop=ALL',
    '--security-opt=no-new-privileges',
    ...(filter ? [`--security-opt=seccomp=${filter}`] : []),
    '--read-only',
    `--user=${NOBODY}`,
    '--ipc=private',
    '--hostname=guest',
    '--workdir=/job',
    '--log-driver=none',
    `--pids-limit=${limits.pids}`,
    `--cpus=${limits.cpus}`,
    '--cpu-shares=128',
    `--memory=${limits.memoryMb}m`,
    `--memory-swap=${limits.memoryMb}m`,
    '--shm-size=64m',
    // A crash dump goes to a program of the owner's system, outside every limit
    // here. The kernel makes none at exactly 1 (at 0 it still calls it).
    '--ulimit=core=1:1',
    `--tmpfs=/job:${files},size=${limits.filesMb}m`,
    `--tmpfs=/tmp:${files},size=${tmpMb}m`,
    // Only this job's own small folder: its door, and two empty name files in
    // place of copies of the owner's.
    `--mount=type=bind,src=${path.join(dir, 'door')},dst=/door,readonly`,
    `--mount=type=bind,src=${path.join(dir, 'resolv.conf')},dst=/etc/resolv.conf,readonly`,
    `--mount=type=bind,src=${path.join(dir, 'hosts')},dst=/etc/hosts,readonly`,
    ...(room.tool === 'podman' ? ['--read-only-tmpfs=false', '--no-hosts', '--http-proxy=false'] : []),
    ...Object.entries(envFor(Boolean(job.door))).map(([k, v]) => `--env=${k}=${v}`),
    // Process 1 of the room, so the guest cannot stop it: the room ends by
    // itself even when nobody is left outside to end it.
    '--entrypoint=/usr/bin/timeout',
    ROOM_IMAGE,
    '--signal=KILL',
    String(limits.seconds + 30),
    'bash',
    '-c',
    ENTER,
    'loki',
    job.command,
    job.door ? 'door' : 'none',
    FORWARD,
    job.archive ? 'files' : 'none',
    PIP,
  ]
}

type Inspected = {
  Config?: { User?: string; Env?: string[] | null }
  HostConfig?: Record<string, unknown>
  Mounts?: { Type?: string; Source?: string; Destination?: string; RW?: boolean }[] | null
  State?: { Status?: string; ExitCode?: number; OOMKilled?: boolean }
}

/** What is missing from the seal of a container that was made, by name. */
export function sealProblems(made: Inspected, dir: string, limits: SealLimits): string[] {
  const host = made.HostConfig ?? {}
  const wrong: string[] = []
  const must = (name: string, ok: boolean) => {
    if (!ok) wrong.push(name)
  }
  const empty = (v: unknown) => v == null || (Array.isArray(v) && v.length === 0)
  const security = (host.SecurityOpt as string[] | null | undefined) ?? []
  must('network', host.NetworkMode === 'none')
  must('privileged', host.Privileged === false)
  must('read-only', host.ReadonlyRootfs === true)
  must('capabilities', empty(host.CapAdd) && !empty(host.CapDrop))
  must('new-privileges', security.some((s) => s.startsWith('no-new-privileges')))
  must('filters', !security.some((s) => /unconfined|disable/.test(s)))
  must('devices', empty(host.Devices) && empty(host.DeviceRequests))
  must('volumes', empty(host.VolumesFrom))
  for (const space of ['PidMode', 'IpcMode', 'UTSMode', 'UsernsMode', 'CgroupnsMode', 'CgroupMode'])
    must(space, !/^(host|container|ns)/.test(String(host[space] ?? '')))
  must('memory', host.Memory === limits.memoryMb * 1024 * 1024 && host.MemorySwap === host.Memory)
  must('processes', host.PidsLimit === limits.pids)
  must('processor', Number(host.NanoCpus) > 0 || Number(host.CpuQuota) > 0)
  must('user', made.Config?.User === NOBODY)
  const known = envFor(false)
  must(
    'environment',
    (made.Config?.Env ?? []).every((e) => {
      const name = e.split('=')[0]!
      return name in known || OTHER_ENV.has(name)
    }),
  )
  const inside = ['door', 'resolv.conf', 'hosts'].map((f) => path.join(dir, f))
  must(
    'folders',
    (made.Mounts ?? []).every(
      (m) => m.Type === 'tmpfs' || (m.Type === 'bind' && m.RW === false && inside.includes(m.Source ?? '')),
    ),
  )
  return wrong
}

const ask = (room: Pick<Room, 'tool'>, args: string[], timeout = 30_000) =>
  quietExec(room.tool, args, { timeout, maxBuffer: 4 * 1024 * 1024 })

async function inspect(room: Room, name: string): Promise<Inspected | null> {
  const r = await ask(room, ['container', 'inspect', name])
  if (!r.ok) return null
  try {
    return (JSON.parse(r.stdout) as Inspected[])[0] ?? null
  } catch {
    return null
  }
}

/** Remove what an earlier run of this program left, running or not. */
export async function sweepRooms(room: Room): Promise<void> {
  const left = await roomsLeft(room)
  if (left.length > 0) await ask(room, ['rm', '--force', ...left])
  fs.rmSync(room.base, { recursive: true, force: true })
}

export async function roomsLeft(room: Room): Promise<string[]> {
  const r = await ask(room, ['ps', '--all', '--quiet', '--filter', `label=${LABEL}=${room.label}`])
  return r.stdout.split('\n').map((l) => l.trim()).filter(Boolean)
}

/** Run one job sealed off, and leave nothing of it. Never throws. */
export async function runSealed(
  room: Room,
  job: SealedJob,
  on: { output: (text: string) => void; signal: AbortSignal },
): Promise<SealedEnd> {
  const broken: SealedEnd = { state: 'failed', exitCode: null, reason: 'seal' }
  const id = randomBytes(6).toString('hex')
  const name = `loki-guest-${id}`
  const dir = path.join(room.base, id)
  const door = job.door ? packageDoor(job.door) : null
  try {
    // The folder is the owner's alone; what is in it has to be readable for
    // "nobody", who sees only the three things mounted from it.
    fs.mkdirSync(room.base, { recursive: true, mode: 0o700 })
    fs.mkdirSync(dir, { mode: 0o700 })
    fs.mkdirSync(path.join(dir, 'door'))
    fs.chmodSync(path.join(dir, 'door'), 0o755)
    for (const [file, text] of [
      ['resolv.conf', ''],
      ['hosts', '127.0.0.1 localhost guest\n::1 localhost\n'],
    ] as const) {
      fs.writeFileSync(path.join(dir, file), text)
      fs.chmodSync(path.join(dir, file), 0o644)
    }
    await door?.listen(path.join(dir, 'door', 's'))
    const made = await ask(room, createArgs(room, name, dir, job, await filterFor(room, dir)), 60_000)
    if (!made.ok) {
      console.warn(`[guest-work] no sealed room: ${made.stderr.trim().slice(-300)}`)
      return broken
    }
    const read = await inspect(room, name)
    const wrong = read ? sealProblems(read, dir, job.limits) : ['unreadable']
    if (wrong.length > 0) {
      console.warn(`[guest-work] seal incomplete, not started: ${wrong.join(', ')}`)
      return broken
    }
    if (on.signal.aborted) return { state: 'stopped', exitCode: null, reason: 'closed' }
    return await attend(room, name, job, on)
  } catch (e) {
    console.warn(`[guest-work] ${e instanceof Error ? e.message : String(e)}`)
    return broken
  } finally {
    door?.close()
    await ask(room, ['rm', '--force', '--volumes', name])
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function attend(
  room: Room,
  name: string,
  job: SealedJob,
  on: { output: (text: string) => void; signal: AbortSignal },
): Promise<SealedEnd> {
  let over: 'time' | 'output' | 'closed' | null = null
  let killing: NodeJS.Timeout | null = null
  // Said until it is over: a room that is only just opening does not hear it.
  const kill = () => {
    void ask(room, ['kill', '--signal=KILL', name])
    killing ??= setInterval(kill, 1_000)
  }
  const end = (why: NonNullable<typeof over>) => {
    if (over) return
    over = why
    kill()
  }
  const child = spawn(room.tool, ['start', '--attach', '--interactive', name], {
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const timer = setTimeout(() => end('time'), job.limits.seconds * 1000)
  const stop = () => end('closed')
  on.signal.addEventListener('abort', stop)
  let said = 0
  for (const stream of [child.stdout, child.stderr]) {
    const decoder = new TextDecoder()
    stream.on('data', (chunk: Buffer) => {
      if (over) return
      const left = job.limits.outputChars - said
      const text = decoder.decode(chunk, { stream: true })
      said += Math.min(text.length, left)
      if (left > 0 && text) on.output(text.slice(0, left))
      if (text.length > left) end('output')
    })
  }
  child.stdin.on('error', () => undefined) // It ended before it read everything.
  if (job.archive) {
    child.stdin.write(`${job.archive.length}\n`)
    child.stdin.write(job.archive)
  }
  child.stdin.end()
  const attached = await new Promise<boolean>((resolve) => {
    child.on('error', () => resolve(false))
    child.on('close', () => resolve(true))
  })
  clearTimeout(timer)
  if (killing) clearInterval(killing)
  on.signal.removeEventListener('abort', stop)
  // The hand that held it may be gone while the room goes on: end it for sure.
  let state = (await inspect(room, name))?.State
  if (state?.Status === 'running') {
    await ask(room, ['kill', '--signal=KILL', name])
    state = (await inspect(room, name))?.State
    over ??= 'closed'
  }
  const exitCode = typeof state?.ExitCode === 'number' ? state.ExitCode : null
  if (over === 'closed') return { state: 'stopped', exitCode: null, reason: 'closed' }
  if (over) return { state: 'failed', exitCode: null, reason: over }
  if (!attached || exitCode === null || state?.Status === 'created')
    return { state: 'failed', exitCode: null, reason: 'seal' }
  if (exitCode === 0) return { state: 'done', exitCode, reason: 'exit' }
  return { state: 'failed', exitCode, reason: state?.OOMKilled ? 'memory' : 'exit' }
}

/** A tool that is here and answers; `off` when one is here and does not. */
export async function findTools(only?: Tool): Promise<{ tools: Tool[]; off: boolean }> {
  const tools: Tool[] = []
  let off = false
  if (only !== 'docker') {
    const podman = await ask({ tool: 'podman' }, ['info', '--format', '{{.Host.Security.Rootless}}'])
    const root = process.getuid?.() === 0
    if (podman.ok && (root || podman.stdout.trim() === 'true')) tools.push('podman')
    else if (!podman.cannotStart) off = true
  }
  if (only !== 'podman') {
    const docker = await ask({ tool: 'docker' }, ['info', '--format', '{{.OSType}}'])
    if (docker.ok && docker.stdout.trim() === 'linux') tools.push('docker')
    else if (!docker.cannotStart) off = true
  }
  return { tools, off }
}

const IMAGE_NEEDS_BYTES = 5 * 1024 ** 3
const PULL_MS = 45 * 60_000

/** The room's image, downloaded once. Only called while the owner has guests on. */
export async function haveImage(tool: Tool): Promise<'yes' | 'disk' | 'download'> {
  if ((await ask({ tool }, ['image', 'inspect', '--format', 'ok', ROOM_IMAGE])).ok) return 'yes'
  const disk = fs.statfsSync(os.homedir())
  if (disk.bavail * disk.bsize < IMAGE_NEEDS_BYTES) return 'disk'
  return (await ask({ tool }, ['pull', '--quiet', ROOM_IMAGE], PULL_MS)).ok ? 'yes' : 'download'
}

/** What a guest gets here: half the computer at most, never all of its free
 *  memory. Null when that would be too little to work with. */
export function limitsFor(
  machine: { cpus: number; totalMb: number; freeMb: number },
  job: { seconds: number; pids: number; outputChars: number },
): SealLimits | null {
  const memoryMb = Math.floor(Math.min(6144, machine.totalMb / 2, machine.freeMb - 1024))
  if (memoryMb < 1024) return null
  return {
    ...job,
    cpus: Math.max(1, Math.floor(machine.cpus / 2)),
    memoryMb,
    filesMb: Math.floor(memoryMb * 0.6),
  }
}
