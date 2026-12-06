/**
 * Runner side of the plain shell's sealed key lane (src/lib/shell-fastlane.ts).
 *
 * `open_shell` hands this runner a key for the tab. It is kept here, in
 * memory, until the tab closes, and from then on the only keystrokes typed
 * into that tab are ones that open cleanly under it: a payload that is not
 * sealed, does not open, is too old or was already typed is dropped, silently
 * (a dropped key is re-typed).
 *
 * A shell tab without a key types nothing at all: no plain keys ever reach a
 * shell. That is a shell opened by a web app from before this lane existed,
 * which has to be opened again once the web app is current. An agent's tab
 * (any tab that is not a shell's) goes through the old path untouched.
 *
 * No PTY import on purpose: what is typed goes through the `write` this is
 * given, so the decision runs in a test with a fake writer.
 */
import { isShellTab } from '@/lib/shell-session'
import { decodeShellFastKey, openShellKeys, type ShellFastChannel } from '@/lib/shell-fastlane'
import type { RawKeyEvent } from '@/lib/event-stream-types'

const keys = new Map<string, Buffer>()
/** Per tab: the IVs typed inside the replay window. */
const seen = new Map<string, Map<string, number>>()

/**
 * Keep the key an `open_shell` command carried. True when the tab is now
 * sealed; false when the command carried no usable key (an older web app), in
 * which case the tab takes no keys.
 */
export function keepShellKey(tab: string, fk: unknown): boolean {
  if (!isShellTab(tab)) return false
  const key = decodeShellFastKey(fk)
  if (!key) return keys.has(tab)
  keys.set(tab, key)
  if (!seen.has(tab)) seen.set(tab, new Map())
  return true
}

/** The tab closed: forget its key. */
export function dropShellKey(tab: string): void {
  keys.delete(tab)
  seen.delete(tab)
}

export function shellTabSealed(tab: string): boolean {
  return keys.has(tab)
}

/**
 * A keystroke event from the bus. `channel` is this runner's own builder
 * channel: a payload sealed for the other builder does not open here.
 */
export function deliverRawKey(
  event: RawKeyEvent,
  deps: { write: (tab: string, bytes: string) => void; channel: ShellFastChannel; now?: number },
): void {
  const key = keys.get(event.tab)
  if (key) {
    let seenForTab = seen.get(event.tab)
    if (!seenForTab) {
      seenForTab = new Map()
      seen.set(event.tab, seenForTab)
    }
    const bytes = openShellKeys({
      key,
      userId: event.u,
      tab: event.tab,
      ch: deps.channel,
      s: event.s,
      ts: event.ts,
      now: deps.now,
      seen: seenForTab,
    })
    if (bytes) deps.write(event.tab, bytes)
    return
  }
  // A shell tab without its key types nothing, plain or sealed.
  if (isShellTab(event.tab)) return
  if (typeof event.b === 'string') deps.write(event.tab, event.b)
}
