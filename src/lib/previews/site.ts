/**
 * One folder site as its owner has it: where it is, what is recorded about
 * it, and the decisions the owner may take (PRD R943, R946). Every route and
 * page that acts on a folder site starts at `loadFolderSite`, so "is it a
 * folder site, and is it yours" is answered in one place.
 */
import { readFile } from "fs/promises";
import path from "path";
import { PREVIEWS } from "@/config/previews";
import { setProjectLiveUrl } from "@/db/queries/atlas";
import {
  countFolderSiteNotes,
  getFolderSiteFacts,
  recordFolderSite,
} from "@/db/queries/folder-sites";
import { findPreviewProject } from "@/db/queries/previews";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { getActiveWidgetToken, upsertWidgetToken } from "@/db/queries/widget-tokens";
import { WIDGET_TOKEN_STATUS } from "@/lib/constants/statuses";
import { isFleetInfrastructureAllowed } from "@/lib/execution-access";
import { previewHostUrl } from "@/lib/previews/address";
import { folderDirOf } from "@/lib/previews/root";
import {
  factsAfterStep,
  folderSiteRefusal,
  folderSiteStanding,
  readFolderSiteFacts,
  type FOLDER_SITE_STEPS,
  type FolderSiteState,
  type FolderSiteStanding,
} from "@/lib/previews/standing";

export type FolderSite = FolderSiteState & {
  userId: string;
  entityId: string;
  userProjectId: string;
  name: string;
  /** The folder's name, which is also its free address. */
  slug: string;
  dir: string;
  /** Where it answers; kept while it is closed. */
  url: string;
};

/** Is the entry page a real one? A folder that cannot be read has nothing to show. */
export async function folderSiteBuilt(dir: string): Promise<boolean> {
  const page = await readFile(path.join(dir, PREVIEWS.entryFile), "utf8").catch(() => null);
  return page !== null && !page.includes(PREVIEWS.placeholderText);
}

/** The folder site this project is, when `userId` owns it; null otherwise. */
export async function loadFolderSite(userId: string, entityId: string): Promise<FolderSite | null> {
  const [up, facts] = await Promise.all([
    getUserProjectByEntityId(userId, entityId),
    getFolderSiteFacts(entityId),
  ]);
  const dir = up && folderDirOf(up.dirPath, facts);
  if (!up || !dir) return null;
  // The folder's own lookup has the last word: `dirPath` is free text, and
  // only the account that may have folder sites is a folder's owner.
  const owner = await findPreviewProject(dir);
  if (owner?.userId !== userId || owner.entityProjectId !== entityId) return null;
  const [built, notes] = await Promise.all([
    folderSiteBuilt(dir),
    countFolderSiteNotes(userId, [entityId]),
  ]);
  const slug = path.basename(dir);
  return {
    userId,
    entityId,
    userProjectId: up.id,
    name: up.name,
    slug,
    dir,
    url: up.liveUrl ?? facts.address ?? previewHostUrl(slug),
    facts,
    built,
    notes: notes[entityId] ?? 0,
    hasRepo: Boolean(up.gitUrl),
  };
}

/** Where each of a person's folder sites stands, for the Projects list. */
export async function folderSiteStandings(
  userId: string,
  projects: readonly { id: string; dirPath?: string | null; metadata?: unknown }[],
): Promise<Record<string, { standing: FolderSiteStanding; notes: number }>> {
  const sites = projects.flatMap((p) => {
    const facts = readFolderSiteFacts(p.metadata);
    const dir = folderDirOf(p.dirPath, facts);
    return dir ? [{ id: p.id, facts, dir }] : [];
  });
  if (sites.length === 0 || !(await isFleetInfrastructureAllowed(userId))) return {};
  const notes = await countFolderSiteNotes(
    userId,
    sites.map((s) => s.id),
  );
  const rows = await Promise.all(
    sites.map(async ({ id, facts, dir }) => {
      const n = notes[id] ?? 0;
      const built = await folderSiteBuilt(dir);
      return [id, { standing: folderSiteStanding({ facts, built, notes: n }), notes: n }] as const;
    }),
  );
  return Object.fromEntries(rows);
}

type Step = (typeof FOLDER_SITE_STEPS)[number];

/**
 * Take one step. The record is what decides whether the site is served, so on
 * closing it is written first and on opening again last: a step that stops
 * halfway leaves the site shut, never open by accident.
 */
export async function takeFolderSiteStep(
  site: FolderSite,
  step: Step,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const refusal = folderSiteRefusal(step, site);
  if (refusal) return { ok: false, error: refusal };
  const { userId, entityId, userProjectId } = site;
  const patch = factsAfterStep(step, site, new Date().toISOString());
  if (step === "close") {
    await recordFolderSite(userId, entityId, patch);
    // No address while closed: it is not a live site, and nothing should
    // watch it, photograph it or call it broken.
    await setProjectLiveUrl(userId, userProjectId, null);
    await switchWidget(userId, entityId, false);
    return { ok: true };
  }
  if (step === "reopen" && site.facts.closedAt) {
    await setProjectLiveUrl(userId, userProjectId, site.url);
    await switchWidget(userId, entityId, true);
  }
  await recordFolderSite(userId, entityId, patch);
  return { ok: true };
}

/** The site's feedback key: paused, not revoked, so the same one comes back. */
async function switchWidget(userId: string, entityId: string, on: boolean): Promise<void> {
  if (!(await getActiveWidgetToken(userId, entityId))) return;
  await upsertWidgetToken(userId, entityId, {
    status: on ? WIDGET_TOKEN_STATUS.ACTIVE : WIDGET_TOKEN_STATUS.PAUSED,
  });
}
