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
