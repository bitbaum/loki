import { getJson, putJson } from "@/lib/api/fetch";
import type { BuilderChannel } from "@/lib/event-stream-types";
import { parseTabAliases } from "@/components/terminal/terminal-agent";

const MOVED_KEY = "loki:terminal-tab-names-moved";
export const localNamesKey = (channel: BuilderChannel) => `loki:terminal-tab-names:${channel}`;

/**
 * The names to show: the account's. Until this browser has sent its own up,
 * they are shown too; after that it keeps a copy for the next first paint.
 */
export function withLocalNames(
  names: Record<BuilderChannel, Record<string, string>>,
): Record<BuilderChannel, Record<string, string>> {
  try {
    const moved = window.localStorage.getItem(MOVED_KEY) !== null;
    const of = (channel: BuilderChannel) => {
      const key = localNamesKey(channel);
      if (!moved)
        return { ...parseTabAliases(window.localStorage.getItem(key) ?? "{}"), ...names[channel] };
      window.localStorage.setItem(key, JSON.stringify(names[channel]));
      return names[channel];
    };
    return { cloud: of("cloud"), local: of("local") };
  } catch {
    return names;
  }
}

/** The names to send up: what only this browser knows. */
export function namesToMove(
  local: Record<string, string>,
  kept: Record<string, string>,
): [tab: string, name: string][] {
  return Object.entries(local).filter(([tab]) => !(tab in kept));
}

/**
 * Names given before they were kept on the account lived in one browser. They
 * are sent up once; a name the account already has is not written over.
 */
export async function moveNamesToDesk(): Promise<void> {
  try {
    if (window.localStorage.getItem(MOVED_KEY)) return;
    const { names } = await getJson<{ names: Record<BuilderChannel, Record<string, string>> }>(
      "/api/v1/desk",
    );
    let failed = false;
    for (const channel of ["cloud", "local"] as const) {
      const local = parseTabAliases(window.localStorage.getItem(localNamesKey(channel)) ?? "{}");
      for (const [tab, name] of namesToMove(local, names[channel])) {
        const res = await putJson("/api/v1/desk/session", { channel, tab, name });
        failed ||= !res.ok;
      }
    }
    if (!failed) window.localStorage.setItem(MOVED_KEY, "1");
  } catch {
    // Offline or no storage: asked again on the next visit.
  }
}
