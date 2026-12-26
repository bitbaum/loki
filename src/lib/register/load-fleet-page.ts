import { orangeCatProjectUrl } from "@/config/orangecat";
import { getPubliclyListedProjects } from "@/db/queries/user-projects";
import type { UserProject } from "@/db/schema";
import { projectTitle } from "@/lib/project-display";
import { readAppsConf } from "./apps-conf";
import type { RegisterRow } from "./build";
import { publicProfilePath } from "./map";
import { orangecatProjectsThatResolve } from "./orangecat";
import { registerInput } from "./project-input";
import {
  fleetPageRows,
  listedProjects,
  publicRegisterRow,
  withProjectWhat,
  type ListedProject,
  type PublicRegisterRow,
} from "./public-register";
import { solonClaims } from "./solon";

/** A project's own title, never its folder name ("loki", "datacat-web"). */
function titlesOf(projects: UserProject[]): (r: RegisterRow) => string {
  const titles = new Map(projects.map((p) => [p.id, projectTitle(p)]));
  return (r) => (r.loki && titles.get(r.loki.id)) || projectTitle({ name: r.name || r.slug });
}

/**
 * The same projects for the footer of every page: /fleet's rows and titles as a
 * signed-out reader sees them, without the Solon and OrangeCat lookups, which
 * add facts to a row and never a row.
 */
export async function loadListedProjects(): Promise<ListedProject[]> {
  const projects = await getPubliclyListedProjects();
  const rows = fleetPageRows(projects.map(registerInput), readAppsConf(), undefined, {
    viewerIsOwner: false,
  });
  return listedProjects(rows, titlesOf(projects));
}

/**
 * What /fleet lists, loaded once for the page and for the signed-out
 * /api/fleet/register. Consent, not ownership: the projects are the publicly
 * LISTED ones across every tenant (scripts/test/public-catalogue-consent.ts).
 */
export async function loadFleetPage({ viewerIsOwner }: { viewerIsOwner: boolean }) {
  const [projects, solon] = await Promise.all([getPubliclyListedProjects(), solonClaims()]);
  const apps = readAppsConf();
  const stored = fleetPageRows(projects.map(registerInput), apps, solon.claims, { viewerIsOwner });
  const rows = withProjectWhat(stored);
  const oc = await orangecatProjectsThatResolve(
    stored.map((r) => r.orangecat?.projectId).filter((id): id is string => !!id),
  );
  return { projects, apps, solon, rows, orangecatLive: oc.live, titleOf: titlesOf(projects) };
}

/** The signed-out register: /fleet's rows with /fleet's fields, nothing more. */
export async function loadPublicRegisterRows(): Promise<{
  rows: PublicRegisterRow[];
  solonChecked: boolean;
}> {
  const page = await loadFleetPage({ viewerIsOwner: false });
  return {
    solonChecked: page.solon.checked,
    rows: page.rows.map((r) =>
      publicRegisterRow(r, {
        title: page.titleOf(r),
        profilePath: publicProfilePath,
        orangecatUrl:
          r.orangecat && page.orangecatLive.has(r.orangecat.projectId)
            ? orangeCatProjectUrl(r.orangecat.projectId)
            : null,
      }),
    ),
  };
}
