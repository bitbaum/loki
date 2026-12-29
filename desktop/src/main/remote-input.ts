/**
 * Press pointer, keys, scroll and clipboard on this computer.
 * X11: xdotool. Wayland: the RemoteDesktop portal when a helper is present,
 * otherwise ydotool. Never a shell string.
 */
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { RemoteInput } from '@/lib/remote-session'

function hasProgram(name: string): boolean {
  const dirs = (process.env.PATH ?? '').split(':').concat(['/usr/bin', '/usr/local/bin', '/run/current-system/sw/bin'])
  return dirs.some((d) => d && existsSync(join(d, name)))
}

function run(bin: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) =>
    execFile(bin, args, { timeout: 5000 }, (err) => (err ? reject(err) : resolve())),
  )
}

const X_BUTTON: Record<string, string> = { left: '1', middle: '2', right: '3' }

function xdotoolFor(input: RemoteInput): string[][] {
  switch (input.kind) {
    case 'move':
      return [['mousemove', '--sync', String(input.x), String(input.y)]]
    case 'down':
      return [
        ['mousemove', '--sync', String(input.x), String(input.y)],
        ['mousedown', X_BUTTON[input.button] ?? '1'],
      ]
    case 'up':
      return [['mouseup', X_BUTTON[input.button] ?? '1']]
    case 'tap':
      return [
        ['mousemove', '--sync', String(input.x), String(input.y)],
        ['click', input.button === 'right' ? '3' : '1'],
      ]
    case 'scroll': {
      const dir = input.dy < 0 ? '4' : '5'
      return [
        ['mousemove', '--sync', String(input.x), String(input.y)],
        ['click', '--repeat', String(Math.abs(input.dy) || 1), dir],
      ]
    }
    case 'key':
      return [[input.down ? 'keydown' : 'keyup', '--clearmodifiers', xKey(input.key)]]
    case 'type':
      return [['type', '--clearmodifiers', '--delay', '8', '--', input.text]]
    case 'clipboard':
      return []
  }
}

function xKey(key: string): string {
  const map: Record<string, string> = {
    Enter: 'Return',
    Escape: 'Escape',
    Backspace: 'BackSpace',
    Tab: 'Tab',
    ' ': 'space',
    ArrowUp: 'Up',
    ArrowDown: 'Down',
    ArrowLeft: 'Left',
    ArrowRight: 'Right',
    PageUp: 'Page_Up',
    PageDown: 'Page_Down',
    Delete: 'Delete',
    Home: 'Home',
    End: 'End',
    Shift: 'Shift_L',
    Control: 'Control_L',
    Alt: 'Alt_L',
    Meta: 'Super_L',
  }
  return map[key] ?? key
}

async function setClipboard(text: string): Promise<void> {
  if (hasProgram('wl-copy')) {
    await new Promise<void>((resolve, reject) => {
      const child = execFile('wl-copy', [], { timeout: 3000 }, (err) => (err ? reject(err) : resolve()))
      child.stdin?.end(text)
    })
    return
  }
  if (hasProgram('xclip')) {
    await new Promise<void>((resolve, reject) => {
      const child = execFile('xclip', ['-selection', 'clipboard'], { timeout: 3000 }, (err) =>
        err ? reject(err) : resolve(),
      )
      child.stdin?.end(text)
    })
  }
}

export async function applyRemoteInput(input: RemoteInput): Promise<void> {
  if (input.kind === 'clipboard') {
    await setClipboard(input.text).catch(() => {})
    return
  }
  const wayland = Boolean(process.env.WAYLAND_DISPLAY) && !process.env.DISPLAY
  if (!wayland && hasProgram('xdotool')) {
    for (const args of xdotoolFor(input)) await run('xdotool', args)
    return
  }
  if (hasProgram('ydotool')) {
    // Reuse the existing ydotool mapping for tap/type/scroll; moves are absolute.
    if (input.kind === 'move') {
      await run('ydotool', ['mousemove', '--absolute', '-x', String(input.x), '-y', String(input.y)])
      return
    }
    if (input.kind === 'tap' || input.kind === 'down') {
      await run('ydotool', ['mousemove', '--absolute', '-x', String(input.x), '-y', String(input.y)])
      await run('ydotool', ['click', input.button === 'right' ? '0xC1' : '0xC0'])
      return
    }
    if (input.kind === 'type') {
      await run('ydotool', ['type', '--key-delay', '8', '--', input.text])
      return
    }
    if (input.kind === 'scroll') {
      await run('ydotool', ['mousemove', '--wheel', '-x', '0', '-y', String(-input.dy)])
      return
    }
    if (input.kind === 'key' && input.down) {
      await run('ydotool', ['key', `${linuxKey(input.key)}:1`, `${linuxKey(input.key)}:0`])
    }
  }
}

function linuxKey(key: string): number {
  const map: Record<string, number> = {
    Escape: 1,
    Enter: 28,
    Backspace: 14,
    Tab: 15,
    ' ': 57,
    ArrowUp: 103,
    ArrowDown: 108,
    ArrowLeft: 105,
    ArrowRight: 106,
  }
  return map[key] ?? 0
}
