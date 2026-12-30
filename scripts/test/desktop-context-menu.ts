/**
 * Right-click context menu and copyability in Loki Desktop.
 *
 * Electron ships no default right-click menu, so every WebContents surface
 * (main window, workbench popouts, embedded browser tabs) must attach one.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  buildContextMenuEntries,
  type ContextMenuActions,
  type ContextMenuEntry,
} from "../../desktop/src/main/context-menu-model";

const called: string[] = [];
const actions: ContextMenuActions = {
  undo: () => called.push("undo"),
  redo: () => called.push("redo"),
  cut: () => called.push("cut"),
  copy: () => called.push("copy"),
  paste: () => called.push("paste"),
  pasteAndMatchStyle: () => called.push("pastePlain"),
  selectAll: () => called.push("selectAll"),
  copyLink: (url) => called.push(`copyLink:${url}`),
  openLink: (url) => called.push(`openLink:${url}`),
  inspect: () => called.push("inspect"),
};

const labels = (entries: ContextMenuEntry[]) =>
  entries.filter((e): e is Exclude<ContextMenuEntry, { type: "separator" }> => !("type" in e));

// Editable input offers full editing and clipboard actions.
const editable = buildContextMenuEntries(
  {
    isEditable: true,
    selectionText: "hello",
    linkURL: "",
    editFlags: {
      canUndo: true,
      canRedo: false,
      canCut: true,
      canCopy: true,
      canPaste: true,
      canSelectAll: true,
    },
  },
  actions,
);
const editableItems = labels(editable);
assert.deepEqual(
  editableItems.map((i) => i.label),
  ["Undo", "Redo", "Cut", "Copy", "Paste", "Paste as Plain Text", "Select All"],
);
assert.equal(editableItems.find((i) => i.label === "Redo")?.enabled, false);
editableItems.find((i) => i.label === "Copy")?.click();
editableItems.find((i) => i.label === "Paste")?.click();
assert.deepEqual(called, ["copy", "paste"]);

// Non-editable selection offers Copy + Select All.
called.length = 0;
const selected = buildContextMenuEntries(
  { isEditable: false, selectionText: "Loki status", linkURL: "" },
  actions,
);
assert.deepEqual(
  labels(selected).map((i) => i.label),
  ["Copy", "Select All"],
);
labels(selected)[0]?.click();
assert.deepEqual(called, ["copy"]);

// Plain page with no selection still offers Select All.
const plain = buildContextMenuEntries(
  { isEditable: false, selectionText: "   ", linkURL: "" },
  actions,
);
assert.deepEqual(
  labels(plain).map((i) => i.label),
  ["Select All"],
);

// Safe https link adds Copy Link Address + Open Link in Browser; unsafe links are ignored.
called.length = 0;
const withLink = buildContextMenuEntries(
  { isEditable: false, selectionText: "", linkURL: "https://loki.orangecat.ch/compute" },
  actions,
);
const linkItems = labels(withLink);
assert.deepEqual(
  linkItems.map((i) => i.label),
  ["Select All", "Copy Link Address", "Open Link in Browser"],
);
linkItems.find((i) => i.label === "Copy Link Address")?.click();
linkItems.find((i) => i.label === "Open Link in Browser")?.click();
assert.deepEqual(called, [
  "copyLink:https://loki.orangecat.ch/compute",
  "openLink:https://loki.orangecat.ch/compute",
]);

const unsafeLink = buildContextMenuEntries(
  { isEditable: false, selectionText: "", linkURL: "javascript:alert(1)" },
  actions,
);
assert.deepEqual(
  labels(unsafeLink).map((i) => i.label),
  ["Select All"],
);

const withDevTools = buildContextMenuEntries(
  { isEditable: false, selectionText: "", linkURL: "", devTools: true },
  actions,
);
assert.deepEqual(
  labels(withDevTools).map((i) => i.label),
  ["Select All", "Inspect Element"],
);

// Every WebContents surface in Loki Desktop wires attachContextMenu, and offline text stays copyable.
const mainSrc = readFileSync(join(process.cwd(), "desktop", "src", "main", "index.ts"), "utf8");
const workbenchSrc = readFileSync(
  join(process.cwd(), "desktop", "src", "main", "workbench-windows.ts"),
  "utf8",
);
const tabsSrc = readFileSync(join(process.cwd(), "desktop", "src", "main", "tab-views.ts"), "utf8");
assert.match(mainSrc, /attachContextMenu\(mainWindow\.webContents/);
assert.match(workbenchSrc, /attachContextMenu\(win\.webContents/);
assert.match(tabsSrc, /attachContextMenu\(wc/);
const offlineStart = mainSrc.indexOf("function offlineHtml");
const offlineEnd = mainSrc.indexOf("const SPLASH_URL");
assert.ok(offlineStart > 0 && offlineEnd > offlineStart);
assert.doesNotMatch(mainSrc.slice(offlineStart, offlineEnd), /user-select\s*:\s*none/i);

console.log("desktop-context-menu: ok");
