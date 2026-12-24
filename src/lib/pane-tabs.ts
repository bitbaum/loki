/**
 * Which open tab an AI tool's process belongs to, and which open tabs have
 * none (R103). Loki started each session in a folder it remembers; that
 * folder decides, because a worktree's name is not its tab's. Pure.
 */
export function tabByFolder(
  openTabs: readonly string[],
  folderOf: (tab: string) => string | null,
): Map<string, string> {
  const out = new Map<string, string>();
  for (const tab of openTabs) {
    const folder = folderOf(tab);
    // Two sessions in one folder: the first keeps the process, the other is
    // still named by `unseenSessions`.
    if (folder && !out.has(folder)) out.set(folder, tab);
  }
  return out;
}

type ToolProcess = { agentId: string; cwd: string; pid: number };

/**
 * The AI tools in one tab, in the order they are reported (R102). The first
 * one IS the session: its name, model and effort are read from it. That is the
 * tool Loki started there, never a second tool's process that happens to run
 * in the same folder (a tool started by a test, or by the session itself) and
 * sorts before it. When its own process cannot be seen (sealed, or just
 * starting) it is still first, with no process id. The rest keep a stable
 * order, so an index does not change between two reports.
 */
export function orderTabTools<T extends ToolProcess>(
  found: readonly T[],
  started: { agentId: string; cwd: string } | null,
): Array<T | ToolProcess> {
  const sorted = [...found].sort((a, b) => (a.agentId + a.cwd).localeCompare(b.agentId + b.cwd));
  if (!started) return sorted;
  const own =
    sorted.find((p) => p.agentId === started.agentId && p.cwd === started.cwd) ??
    sorted.find((p) => p.agentId === started.agentId);
  if (!own) return [{ ...started, pid: 0 }, ...sorted];
  return [own, ...sorted.filter((p) => p !== own)];
}

/** Does the host see this tool in this folder? Another tool there is not it. */
export function toolSeenIn(
  found: readonly ToolProcess[],
  tool: { agentId: string; cwd: string },
): boolean {
  return found.some(
    (p) => p.agentId === tool.agentId && (p.cwd === tool.cwd || p.cwd.startsWith(`${tool.cwd}/`)),
  );
}

/**
 * Open sessions no process was found for (sealed, just starting, or sharing a
 * folder), with the AI tool Loki started in them. Without these the session
 * list drew a nameless "Loki · Ready".
 */
export function unseenSessions(input: {
  openTabs: readonly string[];
  seen: (tab: string) => boolean;
  folderOf: (tab: string) => string | null;
  toolOf: (tab: string) => string | null;
}): Array<{ tab: string; agentCli: string; cwd: string }> {
  return input.openTabs.flatMap((tab) => {
    const agentCli = input.toolOf(tab);
    const cwd = input.folderOf(tab);
    return input.seen(tab) || !agentCli || !cwd ? [] : [{ tab, agentCli, cwd }];
  });
}
