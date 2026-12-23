/**
 * Opens an AI tool's own list in a running session, reads it off the screen
 * and answers it (R57, R58, R86). The page does this when a person taps, the
 * server when the switching policy says automatic: each brings its own way to
 * read the screen and press keys.
 */
import { ESC, typeCommand } from "@/lib/session-keystrokes";
import { menuEntry, menuKeys, modelEntry, toolMenu, type ToolMenu } from "@/lib/tool-menu";

export type MenuDriver = {
  /** The session's screen as it is now; null when it could not be read. */
  read: () => Promise<string | null>;
  onKey: (bytes: string) => void | Promise<void>;
};

const LOOKS = 4;

/** The list on the session's screen, once it differs from the one just answered. */
async function readMenu(s: MenuDriver, before: ToolMenu | null): Promise<ToolMenu | null> {
  const old = JSON.stringify(before?.entries);
  for (let look = 0; look < LOOKS; look++) {
    const screen = await s.read();
    const menu = screen ? toolMenu(screen) : null;
    if (menu && JSON.stringify(menu.entries) !== old) return menu;
    // Answered, and no further list came.
    if (before && !menu && look > 0) return null;
  }
  return null;
}

export async function openMenu(s: MenuDriver, command: string): Promise<ToolMenu | null> {
  await typeCommand(s.onKey, command);
  return readMenu(s, null);
}

/** Chooses an entry; the list it leads to, or null when that settled it. */
export async function chooseEntry(
  s: MenuDriver,
  menu: ToolMenu,
  index: number,
): Promise<ToolMenu | null> {
  for (const key of menuKeys(menu, index)) await s.onKey(key);
  return readMenu(s, menu);
}

/** Only while its list is open: at any other moment Esc stops the work. */
export const closeMenu = async (s: MenuDriver) => s.onKey(ESC);

export type ModelSwitch = "asked" | "no-list" | "not-listed" | "every-session";

/**
 * The running session onto another model of its own tool, for this session
 * only: a list that can only change it for every session is closed again.
 * Claude Code settles it in one list; Codex asks for the effort in a second.
 */
export async function switchModel(
  s: MenuDriver,
  command: string,
  to: { model: string; effort: string | null },
): Promise<ModelSwitch> {
  let menu = await openMenu(s, command);
  if (!menu) return "no-list";
  let entry = modelEntry(menu, to.model);
  const leave = async (why: ModelSwitch) => {
    await closeMenu(s);
    return why;
  };
  if (entry < 0) return leave("not-listed");
  if (!menu.sessionOnly) {
    // Its number opens the effort list. Without one the pick is already made,
    // so a tool that offers neither is caught by what the first list says.
    if (!menu.leadsOn) return leave("every-session");
    const next = await chooseEntry(s, menu, entry);
    if (!next) return "no-list";
    menu = next;
    if (!menu.sessionOnly) return leave("every-session");
    const wanted = to.effort ? menuEntry(menu, to.effort) : -1;
    entry = wanted < 0 ? menu.marked : wanted;
  }
  await chooseEntry(s, menu, entry);
  return "asked";
}
