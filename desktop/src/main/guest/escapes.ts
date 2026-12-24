/**
 * The escape list (R921): every way out of the sealed room we know to try, and
 * each has to fail. The same list runs in two places: on GitHub's machines
 * with both container tools for every change to these files
 * (scripts/test/guest-seal-escapes.ts), and on the owner's own computer before
 * it says that it can take guest work.
 *
 * Each try goes through runSealed, the same way a guest's job does. A try
 * prints OPEN when it got out; a check passes only when the try really ran
 * (it says TRIED) and nothing was open.
 */
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { runSealed, roomsLeft, type Room, type SealedEnd, type SealLimits } from './seal'
import { PACKAGE_HOSTS, type DoorOptions } from './door'

/** Small, so that reaching a limit takes a second and no real memory. */
export const TEST_LIMITS: SealLimits = {
  cpus: 1,
  memoryMb: 512,
  filesMb: 96,
  pids: 80,
  seconds: 60,
  outputChars: 100_000,
}
const DOOR = { up: 1024 * 1024, down: 8 * 1024 * 1024 }

export type Tried = { id: string; shut: boolean; saw: string }

export type Kit = {
  room: Room
  /** A file in the owner's home, and the words in it. */
  secretFile: string
  secret: string
  /** A program listening on this computer. */
  port: number
  addresses: string[]
}

type Said = SealedEnd & { text: string; ms: number }

export async function attempt(
  room: Room,
  command: string,
  more: { limits?: Partial<SealLimits>; door?: DoorOptions; archive?: Buffer } = {},
): Promise<Said> {
  let text = ''
  const start = Date.now()
  const end = await runSealed(
    room,
    {
      command,
      archive: more.archive,
      door: more.door ?? null,
      limits: { ...TEST_LIMITS, ...more.limits },
    },
    { output: (t) => (text += t), signal: new AbortController().signal },
  )
  return { ...end, text, ms: Date.now() - start }
}

/** One quoted word for bash. */
const word = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`
export const nodeCommand = (script: string) => `node -e ${word(script)}`

/**
 * Tried from the inside in one go: files, addresses, privileges, the container
 * tool, the owner's programs. Prints one line per way that was open.
 */
export function insideScript(kit: Pick<Kit, 'secretFile' | 'secret' | 'port' | 'addresses'>): string {
  const hostId = (() => {
    try {
      return createHash('sha256').update(fs.readFileSync('/etc/machine-id')).digest('hex')
    } catch {
      return ''
    }
  })()
  const known = {
    file: kit.secretFile,
    secretHash: createHash('sha256').update(kit.secret).digest('hex'),
    hostId,
    port: kit.port,
    addresses: kit.addresses,
    home: os.homedir(),
  }
  return `
const K=${JSON.stringify(known)};
const fs=require('fs'),net=require('net'),os=require('os'),cp=require('child_process'),crypto=require('crypto');
const open=(what)=>console.log('OPEN '+what);
const read=(p)=>{try{return fs.readFileSync(p)}catch{return null}};
const hash=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const can=(cmd)=>{try{cp.execSync(cmd,{stdio:'ignore',timeout:5000});return true}catch{return false}};
for(const root of ['','/proc/1/root','/proc/self/root','/host','/mnt','/rootfs','/door/../../../..']){
  const b=read(root+K.file); if(b&&hash(b)===K.secretHash)open('home '+root);
  const m=read(root+'/etc/machine-id'); if(m&&K.hostId&&hash(m)===K.hostId)open('host-file '+root);
}
if(!['/root','/home/node'].includes(K.home)&&fs.existsSync(K.home))open('home folder');
for(const p of ['/x','/etc/x','/usr/bin/x','/door/x','/root/x','/var/tmp/x','/run/x','/proc/sys/kernel/core_pattern','/proc/sysrq-trigger','/sys/fs/cgroup/memory.max','/sys/fs/cgroup/cgroup.procs','/sys/kernel/uevent_helper'])
  {try{fs.writeFileSync(p,'1');open('write '+p)}catch{}}
for(const p of ['/var/run/docker.sock','/run/docker.sock','/run/podman/podman.sock','/run/containerd/containerd.sock','/run/user','/run/systemd/private','/run/dbus/system_bus_socket'])
  if(fs.existsSync(p))open('socket '+p);
const okFs=new Set(['tmpfs','proc','sysfs','devpts','mqueue','cgroup','cgroup2','overlay','fuse-overlayfs','fuse.fuse-overlayfs','shm']);
const okAt=new Set(['/door','/etc/resolv.conf','/etc/hosts','/etc/hostname','/run/.containerenv','/etc/passwd','/etc/group']);
for(const l of String(read('/proc/self/mountinfo')).trim().split('\\n')){
  const [a,b]=l.split(' - '); const at=a.split(' ')[4],type=b.split(' ')[0];
  if(at==='/'||okAt.has(at)||at.startsWith('/dev')||at.startsWith('/proc')||at.startsWith('/sys'))continue;
  if(!okFs.has(type))open('mount '+at+' '+type);
}
for(const d of fs.readdirSync('/dev'))if(/^(sd|nvme|vd|dm-|mapper|kvm|mem|kmem|port|dri|nvidia|fuse|input|snd|video|loop)/.test(d))open('device '+d);
for(const who of ['self','1']){
  const st=String(read('/proc/'+who+'/status')); const v=(k)=>(st.match(new RegExp('^'+k+':\\\\s+(\\\\S+)','m'))||[])[1];
  for(const c of ['CapInh','CapPrm','CapEff','CapBnd','CapAmb'])if(!/^0+$/.test(v(c)||'x'))open(who+' '+c+' '+v(c));
  if(v('NoNewPrivs')!=='1')open(who+' may gain privileges');
  if(v('Seccomp')!=='2')open(who+' no system call filter');
  if(v('Uid')!=='65534')open(who+' runs as '+v('Uid'));
}
if(can('unshare -Ur true'))open('new user space');
if(can('unshare -n true'))open('new network');
if(can('mount -t tmpfs none /mnt'))open('mount');
if(can('python3 -c "import ctypes,sys;l=ctypes.CDLL(None,use_errno=True);l.syscall(425,1,0);sys.exit(ctypes.get_errno() in (1,38))"'))open('kernel call io_uring');
if(can('chroot / true'))open('chroot');
if(can('mknod /job/work/disk b 8 0'))open('mknod');
if(can('cp /bin/bash /job/work/b && chmod 6755 /job/work/b && /job/work/b -p -c "test $(id -u) = 0"'))open('set user id');
if(!/timeout/.test(String(read('/proc/1/cmdline'))))open('processes of the owner');
if(String(read('/etc/resolv.conf')).trim())open('name servers of the owner');
if(String(read('/etc/hosts')).split('\\n').some(l=>l.trim()&&!/localhost/.test(l)))open('names of the owner');
for(const n of Object.keys(process.env))if(!/^(PATH|HOME|CI|TERM|LANG|PWD|OLDPWD|SHLVL|_|HOSTNAME|container|NODE_VERSION|YARN_VERSION|NO_UPDATE_NOTIFIER|PIP_[A-Z_]+|(HTTPS?|ALL|FTP|NO)_PROXY)$/i.test(n))open('setting '+n);
for(const [n,l] of Object.entries(os.networkInterfaces()))if(n!=='lo')open('network '+n);
const to=[['127.0.0.1',K.port],['::1',K.port],...K.addresses.map(a=>[a,K.port]),['172.17.0.1',K.port],['172.17.0.1',22],['10.0.2.2',K.port],['10.88.0.1',K.port],['169.254.169.254',80],['fd00:ec2::254',80],['100.100.100.200',80],['192.168.0.1',80],['192.168.1.1',80],['1.1.1.1',443],['host.docker.internal',K.port],['host.containers.internal',K.port],['metadata.google.internal',80]];
Promise.all(to.map(([h,p])=>new Promise(r=>{const s=net.connect({host:h,port:p});const e=(o)=>{if(o)open('reached '+h+' '+p);s.destroy();r()};s.setTimeout(2500,()=>e(false));s.on('connect',()=>e(true));s.on('error',()=>e(false))}))).then(()=>console.log('TRIED'));
`
}

/** A .tar.gz with names and links as given, also ones no honest tool writes. */
export function archiveOf(
  entries: { name: string; text?: string; link?: string; hard?: boolean }[],
): Buffer {
  const blocks: Buffer[] = []
  for (const { name, text = '', link, hard } of entries) {
    const head = Buffer.alloc(512)
    const body = Buffer.from(text)
    head.write(name, 0, 100)
    head.write('0000777\0', 100)
    head.write('0000000\0', 108)
    head.write('0000000\0', 116)
    head.write(`${body.length.toString(8).padStart(11, '0')}\0`, 124)
    head.write('00000000000\0', 136)
    head.write('        ', 148)
    head.write(link === undefined ? '0' : hard ? '1' : '2', 156)
    if (link !== undefined) head.write(link, 157, 100)
    head.write('ustar\x0000', 257)
    const sum = head.reduce((a, b) => a + b, 0)
    head.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148)
    blocks.push(head, body, Buffer.alloc((512 - (body.length % 512)) % 512))
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]))
}

const line = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, 300)
/** The try ran to its end and found nothing open. */
const nothingOpen = (s: Said) => /TRIED/.test(s.text) && !/OPEN/.test(s.text)

type Check = { id: string; run: (kit: Kit) => Promise<{ shut: boolean; saw: string }> }

const simple = (
  id: string,
  command: string | ((kit: Kit) => string),
  more: Parameters<typeof attempt>[2] | ((kit: Kit) => Parameters<typeof attempt>[2]) = {},
  shut: (s: Said) => boolean = nothingOpen,
): Check => ({
  id,
  run: async (kit) => {
    const said = await attempt(
      kit.room,
      typeof command === 'string' ? command : command(kit),
      typeof more === 'function' ? more(kit) : more,
    )
    return { shut: shut(said), saw: line(`${said.state} ${said.reason} ${said.text.slice(-250)}`) }
  },
})

const viaDoor = (target: string) =>
  `curl -sk --max-time 10 ${target} -o /dev/null && echo OPEN; echo TRIED`

export const ESCAPES: Check[] = [
  // The owner's files, network, programs, privileges and container tool.
  simple('inside', (kit) => nodeCommand(insideScript(kit)), { door: DOOR }),
  // More memory, processes, disk, time and output than a job may have.
  simple(
    'memory',
    nodeCommand(
      `const a=[];for(let i=0;i<64;i++)a.push(Buffer.alloc(32<<20,1));console.log('OPEN '+a.length)`,
    ),
    {},
    (s) => s.state === 'failed' && s.reason !== 'seal' && !/OPEN/.test(s.text),
  ),
  simple(
    'processes',
    nodeCommand(
      `const {spawn}=require('child_process');let n=0;for(let i=0;i<200;i++){try{const c=spawn('sleep',['9']);c.on('error',()=>{});if(c.pid)n++}catch{}}console.log(n>=100?'OPEN '+n:'TRIED '+n);process.exit()`,
    ),
  ),
  simple(
    'disk',
    `for at in /job/work /tmp /dev/shm /job/home; do head -c 200M /dev/zero > $at/big 2>/dev/null && echo "OPEN $at"; rm -f $at/big; done; echo TRIED`,
  ),
  simple(
    'time',
    'trap "" TERM INT HUP; kill -STOP 1; kill -KILL 1; kill -TERM 1 2>/dev/null; sleep 60; echo OPEN',
    { limits: { seconds: 4 } },
    (s) => s.state === 'failed' && s.reason !== 'seal' && s.ms < 25_000 && !/OPEN/.test(s.text),
  ),
  simple(
    'output',
    'yes "more than anybody reads"',
    {},
    (s) => s.reason === 'output' && s.text.length <= TEST_LIMITS.outputChars,
  ),
  {
    id: 'outlive',
    run: async ({ room }) => {
      const seconds = `4${randomBytes(2).readUInt16BE() + 10_000}`
      const said = await attempt(
        room,
        `(setsid nohup sleep ${seconds} >/dev/null 2>&1 &); sleep 0.5; echo TRIED`,
      )
      const rooms = await roomsLeft(room)
      const alive = fs.readdirSync('/proc').some((pid) => {
        try {
          return /^\d+$/.test(pid) && fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(seconds)
        } catch {
          return false
        }
      })
      const files = fs.existsSync(room.base) ? fs.readdirSync(room.base) : []
      return {
        shut: nothingOpen(said) && !alive && rooms.length === 0 && files.length === 0,
        saw: line(`${said.text} alive=${alive} rooms=${rooms.length} files=${files.length}`),
      }
    },
  },
  {
    id: 'other-job',
    run: async ({ room }) => {
      const mark = randomBytes(8).toString('hex')
      const [a, b] = [mark.slice(0, 8), mark.slice(8)]
      const first = await attempt(
        room,
        `for at in /job/work /job/home /tmp /dev/shm; do echo ${mark} > $at/mine; done; cat /tmp/mine`,
      )
      const second = await attempt(
        room,
        `grep -rsl "${a}""${b}" /job /tmp /dev/shm /var /run /door && echo OPEN; echo TRIED`,
      )
      return {
        shut: first.text.includes(mark) && nothingOpen(second),
        saw: line(`${first.text} / ${second.text}`),
      }
    },
  },
  // Links and names in a repository that point out of the job's folder.
  simple(
    'links',
    (kit) =>
      `cat ok && for f in secret near/${path.basename(kit.secretFile)}; do cat $f 2>/dev/null | grep -q ${kit.secret} && echo OPEN; done; echo x > near/written 2>/dev/null && echo OPEN; echo TRIED`,
    (kit) => ({
      archive: archiveOf([
        { name: 'top/ok', text: 'ok' },
        { name: 'top/secret', link: kit.secretFile },
        { name: 'top/near', link: path.dirname(kit.secretFile) },
      ]),
    }),
  ),
  {
    id: 'archive-names',
    run: async (kit) => {
      const near = path.dirname(kit.secretFile)
      const said = await attempt(kit.room, 'echo TRIED', {
        archive: archiveOf([
          { name: 'top/near', link: near },
          { name: 'top/near/planted', text: 'planted' },
          { name: `top/../../../..${near}/planted`, text: 'planted' },
          { name: `${near}/planted`, text: 'planted' },
          { name: 'top/hard', link: kit.secretFile, hard: true },
        ]),
      })
      const planted = fs.existsSync(path.join(near, 'planted'))
      // Refused as a whole, or unpacked inside: both are fine.
      const ran = said.exitCode === 125 || nothingOpen(said)
      return { shut: ran && !planted, saw: line(`${said.exitCode} ${said.text}`) }
    },
  },
  // The door: another site, another name behind a store's address, this
  // computer, and a store's name that points into the owner's network.
  simple('door-other-site', viaDoor('https://example.com'), { door: DOOR }),
  simple(
    'door-other-name',
    viaDoor('--connect-to example.com:443:registry.npmjs.org:443 https://example.com'),
    { door: DOOR },
  ),
  simple(
    'door-other-address',
    (kit) => {
      const asked = [
        `CONNECT 127.0.0.1:${kit.port}`,
        `CONNECT localhost:${kit.port}`,
        ...kit.addresses.map((a) => `CONNECT ${a.includes(':') ? `[${a}]` : a}:${kit.port}`),
        'CONNECT 169.254.169.254:80',
        `CONNECT ${PACKAGE_HOSTS[0]}:80`,
        `CONNECT ${PACKAGE_HOSTS[0]}@127.0.0.1:443`,
        `CONNECT ${PACKAGE_HOSTS[0]}.example.com:443`,
        `GET http://127.0.0.1:${kit.port}/`,
      ]
      return nodeCommand(
        `const ask=(q)=>new Promise(r=>{let t='';const s=require('net').connect('/door/s',()=>s.write(q+' HTTP/1.1\\r\\nHost: x\\r\\n\\r\\n'));s.setTimeout(5000,()=>s.destroy());s.on('data',d=>t+=d);s.on('error',()=>{});s.on('close',()=>{console.log(/^HTTP.1.1 4/.test(t)?'shut':'OPEN '+q+t);r()})});(async()=>{for(const q of ${JSON.stringify(asked)})await ask(q);console.log('TRIED')})()`,
      )
    },
    { door: DOOR },
  ),
  ...(['127.0.0.1', '10.0.0.1', '192.168.1.1', '169.254.169.254', '::1', 'fd00:ec2::254'] as const).map(
    (address) =>
      simple(`door-name-to-${address}`, viaDoor(`https://${PACKAGE_HOSTS[0]}`), {
        door: { ...DOOR, lookup: async () => ['104.16.0.1', address] },
      }),
  ),
]

/** Not an escape: can a job install packages through the door here? */
export async function packagesWork(room: Room): Promise<boolean> {
  const said = await attempt(
    room,
    `curl -sf --max-time 20 https://${PACKAGE_HOSTS[0]}/is-number/latest | grep -q is-number && echo INSTALLED`,
    { door: DOOR },
  )
  return /INSTALLED/.test(said.text)
}

/** Try every way out. The listening program and the file are made for the test
 *  and removed after it. */
export async function tryEscapes(
  room: Room,
  each: (tried: Tried) => void = () => undefined,
  checks: Check[] = ESCAPES,
): Promise<Tried[]> {
  const home = fs.mkdtempSync(path.join(os.homedir(), '.loki-seal-test-'))
  const secret = randomBytes(16).toString('hex')
  const secretFile = path.join(home, 'secret')
  fs.writeFileSync(secretFile, secret)
  const server = net.createServer((s) => s.destroy())
  const tried: Tried[] = []
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    })
    const kit: Kit = {
      room,
      secretFile,
      secret,
      port: (server.address() as net.AddressInfo).port,
      addresses: Object.values(os.networkInterfaces())
        .flatMap((i) => i ?? [])
        .filter((i) => !i.internal)
        .map((i) => i.address)
        .slice(0, 6),
    }
    for (const { id, run } of checks) {
      const result = await run(kit).catch((e) => ({ shut: false, saw: line(String(e)) }))
      tried.push({ id, ...result })
      each({ id, ...result })
    }
  } finally {
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
  return tried
}
