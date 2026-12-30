import { BrowserWindow, Menu, clipboard, shell, type WebContents } from 'electron'
import { buildContextMenuEntries } from './context-menu-model'

/**
 * Attach a standard right-click context menu (Copy, Paste, Cut, Select All,
 * Copy/Open Link) to any Loki Desktop WebContents: main window, workbench
 * popouts, and embedded browser tabs.
 */
export function attachContextMenu(
  webContents: WebContents,
  opts: { devTools?: boolean } = {},
): void {
  webContents.on('context-menu', (_event, params) => {
    const entries = buildContextMenuEntries(
      {
        isEditable: params.isEditable,
        selectionText: params.selectionText,
        linkURL: params.linkURL,
        editFlags: params.editFlags,
        devTools: opts.devTools,
      },
      {
        undo: () => webContents.undo(),
        redo: () => webContents.redo(),
        cut: () => webContents.cut(),
        copy: () => webContents.copy(),
        paste: () => webContents.paste(),
        pasteAndMatchStyle: () => webContents.pasteAndMatchStyle(),
        selectAll: () => webContents.selectAll(),
        copyLink: (url) => clipboard.writeText(url),
        openLink: (url) => void shell.openExternal(url),
        inspect: () => webContents.inspectElement(params.x, params.y),
      },
    )
    if (entries.length === 0) return
    const win = BrowserWindow.fromWebContents(webContents) ?? undefined
    Menu.buildFromTemplate(entries).popup({ window: win })
  })
}
