/**
 * Pure right-click context menu model for Loki Desktop windows and tabs.
 *
 * Electron provides no default right-click menu, so without an explicit
 * handler a person cannot right-click to copy, paste, or copy a link. Keeping
 * the menu builder free of Electron runtime imports lets pure unit tests
 * verify every case without launching a window.
 */

export interface ContextMenuEditFlags {
  canUndo?: boolean
  canRedo?: boolean
  canCut?: boolean
  canCopy?: boolean
  canPaste?: boolean
  canSelectAll?: boolean
}

export interface ContextMenuInput {
  isEditable: boolean
  selectionText: string
  linkURL: string
  editFlags?: ContextMenuEditFlags
  devTools?: boolean
}

export interface ContextMenuActions {
  undo: () => void
  redo: () => void
  cut: () => void
  copy: () => void
  paste: () => void
  pasteAndMatchStyle: () => void
  selectAll: () => void
  copyLink: (url: string) => void
  openLink: (url: string) => void
  inspect: () => void
}

export type ContextMenuEntry =
  | { type: 'separator' }
  | { label: string; enabled: boolean; click: () => void }

function safeHttpLink(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export function buildContextMenuEntries(
  params: ContextMenuInput,
  actions: ContextMenuActions,
): ContextMenuEntry[] {
  const flags = params.editFlags ?? {}
  const hasSelection = params.selectionText.trim().length > 0
  const link = safeHttpLink(params.linkURL)
  const entries: ContextMenuEntry[] = []

  if (params.isEditable) {
    entries.push(
      { label: 'Undo', enabled: flags.canUndo !== false, click: actions.undo },
      { label: 'Redo', enabled: flags.canRedo !== false, click: actions.redo },
      { type: 'separator' },
      { label: 'Cut', enabled: Boolean(flags.canCut), click: actions.cut },
      { label: 'Copy', enabled: Boolean(flags.canCopy || hasSelection), click: actions.copy },
      { label: 'Paste', enabled: flags.canPaste !== false, click: actions.paste },
      {
        label: 'Paste as Plain Text',
        enabled: flags.canPaste !== false,
        click: actions.pasteAndMatchStyle,
      },
      { type: 'separator' },
      { label: 'Select All', enabled: flags.canSelectAll !== false, click: actions.selectAll },
    )
  } else {
    if (hasSelection || flags.canCopy) {
      entries.push({ label: 'Copy', enabled: true, click: actions.copy })
    }
    entries.push({
      label: 'Select All',
      enabled: flags.canSelectAll !== false,
      click: actions.selectAll,
    })
  }

  if (link) {
    if (entries.length > 0) entries.push({ type: 'separator' })
    entries.push(
      { label: 'Copy Link Address', enabled: true, click: () => actions.copyLink(link) },
      { label: 'Open Link in Browser', enabled: true, click: () => actions.openLink(link) },
    )
  }

  if (params.devTools) {
    if (entries.length > 0) entries.push({ type: 'separator' })
    entries.push({ label: 'Inspect Element', enabled: true, click: actions.inspect })
  }

  return entries
}
