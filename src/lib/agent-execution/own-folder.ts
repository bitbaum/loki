import { normalizeProjectName } from "@/lib/project-name";

/**
 * Something new, begun on a person's own computer: it has no folder yet and no
 * repository, so Loki names the place and Loki Desktop makes it there, in
 * "Loki" in their home folder. The website never learns where that home is,
 * which is why the place is written `~/Loki/<name>` until it is on the machine.
 *
 * Only this one shape is ever made: a plain name directly under that folder.
 * Any other folder has to exist already. Pure.
 */
const SHAPE = /^~\/Loki\/([a-z0-9][a-z0-9-]{0,79})$/;

/** The first Loki Desktop that makes the folder and, on every Linux, starts
 *  the AI tool in it (0.8.100 could not: desktop/scripts/ci-linux-native.sh). */
export const OWN_FOLDER_SINCE = "0.8.101";

export function ownFolderFor(projectName: string): string | null {
  const dir = `~/Loki/${normalizeProjectName(projectName).slice(0, 80)}`;
  return SHAPE.test(dir) ? dir : null;
}

/** "~/Loki/invoices" → "invoices"; null for every other folder. */
export function ownFolderName(dir: string): string | null {
  return SHAPE.exec(dir)?.[1] ?? null;
}
