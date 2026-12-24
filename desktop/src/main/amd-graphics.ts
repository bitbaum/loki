import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

/** Less than this is a part of the computer's own memory, not a card. */
const CARD_MB = 4_000
const AMD = '0x1002'

const read = (file: string): string | null => {
  try {
    return readFileSync(file, 'utf8').trim() || null
  } catch {
    return null
  }
}

/**
 * AMD cards, as the Linux kernel lists them: no program to install or start.
 * Intel's driver does not say how much memory a card has, so those cannot be
 * told from the graphics inside a processor and are left out.
 */
export function readAmdCards(root = '/sys/class/drm'): Array<{ name: string; memoryMb: number }> {
  let entries: string[]
  try {
    entries = readdirSync(root)
  } catch {
    return []
  }
  return entries
    .filter((e) => /^card\d+$/.test(e))
    .sort()
    .flatMap((e) => {
      const device = path.join(root, e, 'device')
      if (read(path.join(device, 'vendor')) !== AMD) return []
      const memoryMb = Math.round(
        Number(read(path.join(device, 'mem_info_vram_total')) ?? 0) / 1024 ** 2,
      )
      if (!(memoryMb >= CARD_MB)) return []
      return [{ name: read(path.join(device, 'product_name')) ?? 'AMD graphics card', memoryMb }]
    })
}
