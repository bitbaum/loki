"use client";

import { peekTabOnce } from "@/lib/peek-tab-client";
import { ESC, typeCommand } from "@/lib/session-keystrokes";
import { menuKeys, toolMenu, type ToolMenu } from "@/lib/tool-menu";

/** A session whose own lists Loki opens, reads and answers. */
export type MenuSession = {
  tab: string;
  channel: "cloud" | "local";
  onKey: (bytes: string) => void | Promise<void>;
};

const LOOKS = 4;

/** The list on the session's screen, once it differs from the one just answered. */
async function readMenu(s: MenuSession, before: ToolMenu | null): Promise<ToolMenu | null> {
  const old = JSON.stringify(before?.entries);
  for (let look = 0; look < LOOKS; look++) {
    const screen = await peekTabOnce(s.tab, undefined, s.channel);
    const menu = screen ? toolMenu(screen) : null;
    if (menu && JSON.stringify(menu.entries) !== old) return menu;
    // Answered, and no further list came.
    if (before && !menu && look > 0) return null;
  }
  return null;
}

export async function openMenu(s: MenuSession, command: string): Promise<ToolMenu | null> {
  await typeCommand(s.onKey, command);
  return readMenu(s, null);
}

/** Chooses an entry; the list it leads to, or null when that settled it. */
export async function chooseEntry(
  s: MenuSession,
  menu: ToolMenu,
  index: number,
): Promise<ToolMenu | null> {
  for (const key of menuKeys(menu, index)) await s.onKey(key);
  return readMenu(s, menu);
}

/** Only while its list is open: at any other moment Esc stops the work. */
export const closeMenu = async (s: MenuSession) => s.onKey(ESC);
