// SSOT for requesting a NEW site from the fleet.
//
// Mirrors hosted-runner/dispatch.ts, which is the same idea for coding tasks:
// every caller — the CLI, a future Control button, an OrangeCat "build me a
// site" flow — funnels through here so validation and enqueue happen in exactly
// one place. A second caller that builds its own payload is how one path grows
// a check the other lacks.
//
// The validation lives in new-site.ts and runs TWICE on purpose: here, so a bad
// request is refused at the door with a useful message instead of sitting in a
// queue until a runner rejects it minutes later; and again in the runner, which
// is the process that actually executes and therefore cannot trust that anyone
// upstream checked. Neither is redundant — one is UX, the other is the boundary.

import {
  enqueueHostedNewSiteCommand,
  enqueueHostedRetireSiteCommand,
} from "@/db/queries/pending-commands";
import { validateNewSiteRequest, type NewSiteRequest } from "@/lib/hosted-runner/new-site";
import { NEW_SITE_NOT_SERVED } from "@/lib/hosted-runner/new-site-notice";
import { hostedRunnerServes } from "@/lib/hosted-runner/serves";
import { validateRetireSiteRequest, type RetireSiteRequest } from "@/lib/hosted-runner/retire-site";
import { createDataSite, dataSitesEnabled, isDataSiteKind } from "@/lib/sites/data-site";

export type ProvisionSiteResult =
  /** An app: a repository, a process and a deploy, queued (minutes). */
  | { ok: true; mode: "repo"; commandId: string; request: NewSiteRequest; host: string }
  /**
   * A site that is content only: a row the sites engine serves, created now
   * (ADR-0001 D5). The preview answers at once; the free host answers once
   * the owner publishes.
   */
  | {
      ok: true;
      mode: "data";
      siteId: string;
      projectId: string;
      previewUrl: string;
      request: NewSiteRequest;
      host: string;
    }
  | { ok: false; status: number; error: string };

/**
 * Create a site.
 *
 * A content-only site (`client-site`, `demo`) is created here and now as a
 * row. Anything with code of its own is queued: provisioning runs a repo
 * creation, a box sync and a deploy, which takes minutes, so the caller polls
 * the command (or watches Activity) rather than holding a request open.
 */
export async function requestNewSite(
  userId: string,
  input: unknown,
  opts: { baseDomain?: string } = {},
): Promise<ProvisionSiteResult> {
  const parsed = validateNewSiteRequest(input);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.reason };
  }
  const req = parsed.value;
  const baseDomain = opts.baseDomain ?? "orangecat.ch";
  if (isDataSiteKind(req.kind) && dataSitesEnabled()) {
    const made = await createDataSite(userId, { slug: req.slug, title: req.title }, { baseDomain });
    if (!made.ok) return made;
    return { ...made, mode: "data", request: req };
  }
  // Only the hosted runner takes this command, and it works for one account:
  // anyone else's request would sit in the queue and be dropped.
  if (!(await hostedRunnerServes(userId))) {
    return { ok: false, status: 409, error: NEW_SITE_NOT_SERVED };
  }
  const commandId = await enqueueHostedNewSiteCommand(userId, {
    slug: req.slug,
    title: req.title,
    kind: req.kind,
    status: req.status,
  });
  return {
    ok: true,
    mode: "repo",
    commandId,
    request: req,
    host: `${req.slug}.${baseDomain}`,
  };
}

export type RetireSiteQueued =
  | { ok: true; commandId: string; request: RetireSiteRequest; confirmed: boolean }
  | { ok: false; status: number; error: string };

/**
 * Queue a site retirement — the single door, for the same reason requestNewSite
 * is: a second caller building its own payload is how one path grows a check
 * the other lacks, and this is the path that destroys things.
 *
 * `confirm` is the whole safety model. False (the default) runs the script in
 * plan mode, which performs no action and returns the list of what WOULD be
 * touched; true carries it out. A caller that never passes true can only ever
 * produce a preview.
 */
export async function requestRetireSite(
  userId: string,
  input: unknown,
  opts: { confirm?: boolean } = {},
): Promise<RetireSiteQueued> {
  const parsed = validateRetireSiteRequest(input);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.reason };
  }
  const req = parsed.value;
  const confirmed = opts.confirm === true;
  const commandId = await enqueueHostedRetireSiteCommand(userId, {
    slug: req.slug,
    mode: req.mode,
    repo: req.repo,
    forceClient: req.forceClient,
    confirm: confirmed,
  });
  return { ok: true, commandId, request: req, confirmed };
}
