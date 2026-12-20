/**
 * Zero-overhead Linux localhost dev-server detector.
 *
 * Reads `/proc/net/tcp` and `/proc/net/tcp6` directly (no shell spawn, works
 * identically across NixOS, Ubuntu, Arch, Wayland, and X11) to surface active
 * local web servers (e.g. :3000, :5173, :4321, :8080) as 1-click suggestions
 * in Loki Desktop's right-pane New Tab view.
 */
import { existsSync, readFileSync } from 'fs'

export interface LocalDevPort {
  port: number
  url: string
  label: string
}

const KNOWN_DEV_PORTS: Record<number, string> = {
  3000: 'Next.js / Node',
  3001: 'App server',
  4000: 'Dev server',
  4173: 'Vite preview',
  4321: 'Astro',
  5173: 'Vite',
  5174: 'Vite',
  8000: 'HTTP / Python',
  8080: 'Web server',
  8787: 'Worker dev',
}

function parseProcTcpPorts(path: string): number[] {
  if (!existsSync(path)) return []
  try {
    const lines = readFileSync(path, 'utf8').split('\n').slice(1)
    const ports: number[] = []
    for (const line of lines) {
      const cols = line.trim().split(/\s+/)
      // State 0A = TCP_LISTEN
      if (cols.length < 4 || cols[3] !== '0A') continue
      const localAddr = cols[1] ?? ''
      const portHex = localAddr.split(':')[1]
      if (!portHex) continue
      const port = parseInt(portHex, 16)
      if (!Number.isFinite(port)) continue
      // Filter to typical user dev port ranges (avoid privileged & ephemeral noise)
      if ((port >= 3000 && port <= 9999) || port === 1313) {
        ports.push(port)
      }
    }
    return ports
  } catch {
    return []
  }
}

/** Detect listening local web dev servers on this Linux machine. */
export function scanLocalDevPorts(): LocalDevPort[] {
  const seen = new Set<number>()
  for (const p of [...parseProcTcpPorts('/proc/net/tcp'), ...parseProcTcpPorts('/proc/net/tcp6')]) {
    seen.add(p)
  }
  return Array.from(seen)
    .sort((a, b) => a - b)
    .slice(0, 12)
    .map((port) => ({
      port,
      url: `http://localhost:${port}`,
      label: KNOWN_DEV_PORTS[port] ?? `localhost:${port}`,
    }))
}
