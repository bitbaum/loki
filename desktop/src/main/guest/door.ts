/**
 * The one door out of a sealed guest job (R921): package stores by name, and
 * nothing else. The job has no network at all; this proxy listens on a unix
 * socket that is mounted into it, so every rule here is enforced on the owner's
 * side, outside the seal.
 *
 * What gets through: CONNECT to port 443 of a name on the list, whose address
 * is a public one at the moment of connecting (the address that was checked is
 * the address connected to, so a name cannot change its mind in between), and
 * whose first message asks for that same name. A store behind a shared front
 * could otherwise be used to reach any other site behind the same front.
 */
import dns from 'node:dns/promises'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import type { Duplex } from 'node:stream'

export const PACKAGE_HOSTS = [
  'registry.npmjs.org',
  'registry.yarnpkg.com',
  'pypi.org',
  'files.pythonhosted.org',
  'index.crates.io',
  'static.crates.io',
  'proxy.golang.org',
  'sum.golang.org',
  'rubygems.org',
  'index.rubygems.org',
  'repo.maven.apache.org',
] as const

const closed = new net.BlockList()
for (const [from, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  closed.addSubnet(from, bits, 'ipv4')
for (const [from, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  closed.addSubnet(from, bits, 'ipv6')
/** Every IPv6 address given out to the public internet starts here. */
const publicV6 = new net.BlockList()
publicV6.addSubnet('2000::', 3, 'ipv6')

/** On the public internet, and not this computer itself. */
export function isPublicAddress(
  address: string,
  own: readonly string[] = Object.values(os.networkInterfaces()).flatMap((i) => i ?? []).map((i) => i.address),
): boolean {
  if (own.includes(address)) return false
  const family = net.isIP(address)
  if (family === 4) return !closed.check(address, 'ipv4')
  if (family === 6) return publicV6.check(address, 'ipv6') && !closed.check(address, 'ipv6')
  return false
}

/**
 * The name a TLS connection asks for in its first message. 'more': not all of
 * it is here yet. null: it is no TLS, asks for no name, or hides the name.
 */
export function helloName(data: Buffer): string | 'more' | null {
  if (data.length >= 1 && data[0] !== 0x16) return null
  if (data.length < 5) return 'more'
  const size = data.readUInt16BE(3)
  if (size > 16_384) return null
  if (data.length < 5 + size) return 'more'
  const hello = data.subarray(5, 5 + size)
  try {
    // One whole ClientHello in one record; a split one is refused.
    if (hello[0] !== 1 || hello.readUIntBE(1, 3) + 4 !== hello.length) return null
    let at = 4 + 2 + 32
    at += 1 + hello[at]! // session
    at += 2 + hello.readUInt16BE(at) // ciphers
    at += 1 + hello[at]! // compression
    const end = at + 2 + hello.readUInt16BE(at)
    if (end !== hello.length) return null
    at += 2
    let name: string | null = null
    while (at < end) {
      const type = hello.readUInt16BE(at)
      const length = hello.readUInt16BE(at + 2)
      const body = hello.subarray(at + 4, at + 4 + length)
      if (body.length !== length) return null
      if (type === 0xfe0d) return null // an encrypted name says another one outside
      if (type === 0) {
        if (name !== null || body[2] !== 0) return null
        const long = body.readUInt16BE(3)
        if (body.readUInt16BE(0) !== body.length - 2 || long !== body.length - 5) return null
        name = body.subarray(5).toString('latin1').toLowerCase()
      }
      at += 4 + length
    }
    return name
  } catch {
    return null // it ends in the middle of a field
  }
}

export type Door = {
  listen: (socketPath: string) => Promise<void>
  close: () => void
}

export type DoorOptions = {
  hosts?: readonly string[]
  lookup?: (host: string) => Promise<string[]>
  connect?: (address: string) => net.Socket
  isPublic?: (address: string) => boolean
  /** Bytes one job may move, each way. */
  up: number
  down: number
}

const HELLO_MS = 15_000
const QUIET_MS = 120_000

export function packageDoor(options: DoorOptions): Door {
  const hosts = new Set<string>(options.hosts ?? PACKAGE_HOSTS)
  const lookup =
    options.lookup ??
    (async (host: string) => (await dns.lookup(host, { all: true })).map((a) => a.address))
  const connect =
    options.connect ?? ((address: string) => net.connect({ host: address, port: 443 }))
  const isPublic = options.isPublic ?? ((a: string) => isPublicAddress(a))
  const open = new Set<Duplex>()
  let up = 0
  let down = 0

  const refuse = (client: Duplex) => {
    client.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n')
  }

  const server = http.createServer((_req, res) => {
    res.writeHead(403, { connection: 'close' }).end()
  })
  server.maxConnections = 48
  server.on('connection', (s) => {
    open.add(s)
    s.on('close', () => open.delete(s))
  })
  server.on('clientError', (_e, s) => s.destroy())
  server.on('connect', (req: http.IncomingMessage, client: Duplex, head: Buffer) => {
    client.on('error', () => client.destroy())
    const host = /^([a-z0-9.-]+):443$/.exec((req.url ?? '').toLowerCase())?.[1]
    if (!host || !hosts.has(host)) return refuse(client)
    void (async () => {
      const addresses = await lookup(host).catch(() => [])
      // One private address among them is a name nobody should trust.
      if (addresses.length === 0 || !addresses.every(isPublic) || client.destroyed)
        return refuse(client)
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      pass(host, addresses[0]!, client, head)
    })()
  })

  function pass(host: string, address: string, client: Duplex, head: Buffer): void {
    let held = head
    const timer = setTimeout(() => client.destroy(), HELLO_MS)
    client.on('close', () => clearTimeout(timer))
    const read = (chunk: Buffer) => {
      held = Buffer.concat([held, chunk])
      const name = helloName(held)
      if (name === 'more') return
      client.off('data', read)
      client.pause()
      clearTimeout(timer)
      if (name !== host) return void client.destroy()
      const far = connect(address)
      open.add(far)
      const end = () => {
        far.destroy()
        client.destroy()
        open.delete(far)
      }
      far.setTimeout(QUIET_MS, end)
      far.on('error', end)
      far.on('close', end)
      client.on('close', end)
      far.on('connect', () => {
        up += held.length
        far.write(held)
        client.on('data', (d: Buffer) => {
          up += d.length
          if (up > options.up) end()
        })
        far.on('data', (d: Buffer) => {
          down += d.length
          if (down > options.down) end()
        })
        client.pipe(far)
        far.pipe(client)
      })
    }
    client.on('data', read)
    if (head.length > 0) read(Buffer.alloc(0))
  }

  return {
    listen: (socketPath) =>
      new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen({ path: socketPath, readableAll: true, writableAll: true }, () => {
          server.off('error', reject)
          resolve()
        })
      }),
    close: () => {
      for (const s of open) s.destroy()
      server.close()
    },
  }
}
