export function launchProjects<T extends { dirPath?: string | null; gitUrl?: string | null }>(
  projects: readonly T[],
): T[] {
  return projects.filter((project) => Boolean(project.dirPath || project.gitUrl));
}
