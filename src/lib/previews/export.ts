/**
 * A folder site becomes a project of its own (PRD R945): its folder's history,
 * as it is, in a private repository on the person's OWN GitHub. Nothing is
 * rebuilt and nothing in the folder changes: it keeps being served from there.
 */
import { recordFolderSite } from "@/db/queries/folder-sites";
import { patchProject } from "@/db/queries/projects";
import { updateUserProject } from "@/db/queries/user-projects";
import { CODE_CUSTODY } from "@/db/schema/user-projects";
import { githubLoginFor } from "@/lib/github-provision";
import {
  prepareExport,
  pushExport,
  repoForExport,
  type PreparedExport,
} from "@/lib/previews/export-copy";
import type { FolderSite } from "@/lib/previews/site";
import { folderSiteRefusal } from "@/lib/previews/standing";
import { gh, type OwnRepoFailure } from "@/lib/sites/own-repo";

export type ExportResult =
  | { ok: true; repoUrl: string }
  | OwnRepoFailure
  | { ok: false; status: number; code: "not-now"; error: string };

export async function exportFolderSite(
  site: FolderSite,
  input: {
    database: boolean;
    /** The person's own GitHub sign-in; the studio's never stands in for it. */
    token: string | null;
    /** Where their builder keeps the checkout from now on. */
    checkoutDir: string | null;
  },
): Promise<ExportResult> {
  const refusal = folderSiteRefusal("app", site);
  if (refusal) return { ok: false, status: 409, code: "not-now", error: refusal };
  const login = input.token ? await githubLoginFor(input.token) : null;
  if (!input.token || !login)
    return { ok: false, status: 409, code: "needs-github", error: "Connect GitHub first." };

  let prepared: PreparedExport | null = null;
  try {
    prepared = await prepareExport(site.dir, {
      slug: site.slug,
      name: site.name,
      database: input.database,
    });
    const target = await repoForExport(gh, input.token, login, {
      name: site.slug,
      description: `${site.name}, made with Loki`,
      head: prepared.head,
    });
    if (!target.ok) return target;
    const repoUrl = target.repo.html_url;
    await pushExport(prepared, repoUrl, input.token);

    // The folder goes on the record before the project points elsewhere, so
    // there is no moment in which the site's address finds no project.
    await recordFolderSite(site.userId, site.entityId, { dir: site.dir });
    await updateUserProject(site.userProjectId, site.userId, {
      gitUrl: repoUrl,
      dirPath: input.checkoutDir,
      codeCustody: CODE_CUSTODY.OWN,
    });
    await patchProject(site.userId, site.entityId, { gitUrl: repoUrl });
    return { ok: true, repoUrl };
  } catch (e) {
    // Git's own words name temporary paths, never the token; still not for a person.
    console.error("[folder-site] export failed:", e instanceof Error ? e.message : "unknown");
    return {
      ok: false,
      status: 502,
      code: "github",
      error: "The site's history did not reach GitHub. Nothing changed here. Try again.",
    };
  } finally {
    await prepared?.cleanup();
  }
}
