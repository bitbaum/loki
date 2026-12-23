"use client";

import { peekTabOnce } from "@/lib/peek-tab-client";
import type { MenuDriver } from "@/lib/tool-menu-drive";

/** A session whose own lists the page opens, reads and answers. */
export type MenuSession = {
  tab: string;
  channel: "cloud" | "local";
  onKey: (bytes: string) => void | Promise<void>;
};

export const menuDriver = (s: MenuSession): MenuDriver => ({
  read: () => peekTabOnce(s.tab, undefined, s.channel),
  onKey: s.onKey,
});
