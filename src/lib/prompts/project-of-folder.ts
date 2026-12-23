/**
 * Which project a session's folder belongs to: its own checkout, or one of
 * the copies Loki makes for a session (`…/worktrees/<project>-<run>/<run>`).
 * Null when it is none of the account's projects. Pure.
 */
export type FolderProject = {
  id: string | null;
  name: string;
  slug?: string | null;
  dirPath: string | null;
};

const COPY = /\/worktrees\/(.+?)(?:-[0-9a-f]{8})?(?:\/|$)/i;

export function projectOfFolder<T extends FolderProject>(
  projects: readonly T[],
  folder: string,
): T | null {
  let best: T | null = null;
  for (const p of projects) {
    const dir = p.dirPath?.replace(/\/+$/, "");
    if (!dir || (folder !== dir && !folder.startsWith(`${dir}/`))) continue;
    if (!best || dir.length > best.dirPath!.length) best = p;
  }
  if (best) return best;
  const copied = COPY.exec(folder)?.[1]?.toLowerCase();
  if (!copied) return null;
  const named = (p: T) =>
    [p.name, p.slug, p.dirPath?.split("/").pop()]
      .filter((n): n is string => Boolean(n))
      .map((n) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-"));
  return projects.find((p) => named(p).includes(copied.replace(/[^a-z0-9]+/g, "-"))) ?? null;
}
