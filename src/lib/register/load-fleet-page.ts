import { orangeCatProjectUrl } from "@/config/orangecat";
import { getPubliclyListedProjects } from "@/db/queries/user-projects";
import { projectTitle } from "@/lib/project-display";
import { readAppsConf } from "./apps-conf";
import { publicProfilePath } from "./map";
import { orangecatProjectsThatResolve } from "./orangecat";
import { registerInput } from "./project-input";
import {
  fleetPageRows,
  publicRegisterRow,
  withProjectWhat,
  type PublicRegisterRow,
} from "./public-register";
import { solonClaims } from "./solon";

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
  // A project's own title, never its folder name ("loki", "datacat-web").
  const titles = new Map(projects.map((p) => [p.id, projectTitle(p)]));
  const titleOf = (r: (typeof rows)[number]) =>
    (r.loki && titles.get(r.loki.id)) || projectTitle({ name: r.name || r.slug });
  return { projects, apps, solon, rows, orangecatLive: oc.live, titleOf };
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
