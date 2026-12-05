import { siteName } from "@/lib/brief-project-name";
import { specFromBrief } from "@/lib/sites/from-brief";
import type { CreateDataSiteResult } from "@/lib/sites/data-site";

/**
 * An approved build request made straight into a site row (ADR-0001 D5), when
 * LOKI_DATA_SITES is on: a project, a `sites` row and version 1 from the
 * brief, within the request — no agent, no repository, no queue. The preview
 * answers at sites.<base>/<id> at once because the engine reads the row.
 *
 * The preview has no access code: the engine serves a preview at its
 * unguessable id (ADR-0001 D3) and has no code gate, so there is none to hand
 * out. Saying otherwise would be a lie in the visitor's email.
 */
export type SitePathDeps = {
  createDataSite: (
    userId: string,
    req: { slug: string; title: string; spec: unknown; note: string },
    opts: { baseDomain: string },
  ) => Promise<CreateDataSiteResult>;
  baseDomain: string;
};

export type SitePathResult =
  | { ok: true; projectId: string; previewUrl: string }
  | { ok: false; status: number; error: string };

/** The address is the site's own name; a taken one gets -2, -3, … (at most this many tries). */
const SLUG_TRIES = 20;

export async function buildFromBriefAsSite(
  operatorId: string,
  request: { id: string; website: string; brief: Record<string, unknown> },
  deps: SitePathDeps,
): Promise<SitePathResult> {
  const name = siteName(request.website);
  const spec = specFromBrief(name, request.brief);
  let last = "That address is taken.";
  for (let n = 1; n <= SLUG_TRIES; n++) {
    const slug = n === 1 ? name : `${name}-${n}`;
    const made = await deps.createDataSite(
      operatorId,
      { slug, title: name, spec, note: `From build request ${request.id}` },
      { baseDomain: deps.baseDomain },
    );
    if (made.ok) return { ok: true, projectId: made.projectId, previewUrl: made.previewUrl };
    // Only a taken address is worth another try; a bad one will not improve.
    if (made.status !== 409) return { ok: false, status: made.status, error: made.error };
    last = made.error;
  }
  return { ok: false, status: 409, error: last };
}
