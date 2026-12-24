/** A project and where its work goes, as the project itself stores it. */
export type ProjectPlace = {
  id: string;
  name: string;
  isActive?: boolean;
  builderPref?: string | null;
  machinePref?: string | null;
};

/**
 * The projects that work on this computer, and the ones that could. A project
 * sent to Loki Cloud may still name a computer from before: the name only
 * counts while its work goes to the person's own computers, so it is not
 * "here" until it is put here again.
 */
export function projectsOn(projects: readonly ProjectPlace[], computer: string) {
  const shown = projects
    .filter((p) => p.isActive !== false)
    .sort((a, b) => a.name.localeCompare(b.name));
  const isHere = (p: ProjectPlace) => p.machinePref === computer && p.builderPref === "local";
  return { here: shown.filter(isHere), elsewhere: shown.filter((p) => !isHere(p)) };
}
