import type { SessionIndexRow } from "@/lib/session-index-load";
import {
  earlierDistinguisher,
  fullSessionTitle,
  sessionDisplayTitle,
  untitledSessionTitle,
} from "@/lib/session-list-display";
import { readableTabName } from "./terminal-tab-order";

type Named = Pick<SessionIndexRow, "projectKey" | "title"> & {
  lastActivityAt?: string | null;
  ended?: { at: string } | null;
  folder?: string | null;
  branch?: string | null;
};

/** "…/corner-shop/11111111": the end of a folder says which project and worktree. */
export function folderTail(folder: string): string {
  return earlierDistinguisher(folder) ?? folder;
}

/** "Heidi · drills and verb forms": the project, then what the session is for. */
export function sessionLine(s: Named, timeZone?: string): string {
  return sessionDisplayTitle(
    readableTabName(s.projectKey),
    s.title,
    s.ended?.at ?? s.lastActivityAt,
    timeZone,
    { folder: s.folder, branch: s.branch },
  );
}

/** An open session under the name its tab and the header show (R112). */
export function openName(
  s: SessionIndexRow,
  names: Readonly<Record<string, string>> | undefined,
  timeZone?: string,
): string {
  return names?.[s.tab?.toLowerCase() ?? ""] ?? sessionLine(s, timeZone);
}

/** The stored title, including a brief or path the short line hid. */
export function sessionFullTitle(s: Named, timeZone?: string): string {
  const project = readableTabName(s.projectKey);
  const untitled = untitledSessionTitle(s.ended?.at ?? s.lastActivityAt, timeZone);
  const full = fullSessionTitle(s.title, untitled);
  if (!full || full === untitled || full.toLowerCase() === project.toLowerCase()) {
    return sessionLine({ ...s, title: null }, timeZone);
  }
  return `${project} · ${full}`;
}
