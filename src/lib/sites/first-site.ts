/**
 * The door to a site Loki writes: who may start one, making it, and handing
 * its build to the runner. Routes call these; build-run.ts does the writing.
 *
 * Limits (config/first-site.ts), all counted from what is recorded:
 * - an account that is not the operator: FIRST_SITE.sitesPerAccount sites,
 *   FIRST_SITE.changesPerSite changes on each;
 * - one account: FIRST_SITE.buildsPerAccountPerDay builds a day, deleted sites
 *   included;
 * - everyone together: FIRST_SITE.buildsPerDay builds a day;
 * - the demo account: none (it is read-only).
 */
import type { SiteSpec } from "@bitbaum/sitekit";
import { FIRST_SITE, FIRST_SITE_COPY } from "@/config/first-site";
import { addSiteVersion, getSiteForProject, getSiteVersionBody } from "@/db/queries/sites";
import {
  siteBuildRequests,
  countSiteBuilds,
  countSiteBuildsSince,
  finishSiteBuild,
  latestSiteBuild,
  saveSiteBuildSteps,
  sitesLokiWroteFor,
  startSiteBuild,
} from "@/db/queries/site-builds";
import type { Site } from "@/db/schema";
import { isOperatorId } from "@/lib/auth/operator";
import { RATE_LIMIT_WINDOW_LONG_MS } from "@/lib/constants/time";
import { isDemoUserId } from "@/lib/demo-guard";
import { GROQ_STRONG_MODEL, callGroqText } from "@/lib/groq";
import { checkRateLimit } from "@/lib/rate-limit";
import { slugifyPreviewName } from "@/lib/previews/root";
import { sitesBaseDomain } from "@/lib/site-cd";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import { applyContact, contactFacts, contactOf, type SiteContact } from "@/lib/sites/contact";
import { createDataSite } from "@/lib/sites/data-site";
import {
  runFirstSiteBuild,
  runSiteChange,
  type AskModel,
  type BuildSink,
} from "@/lib/sites/build-run";

/** Requests an hour, whichever door they come through (the website, an agent). */
const HOURLY = {
  "first-site": { limit: 5, error: "That is many sites in an hour. Try again in a little while." },
  "site-change": {
    limit: 30,
    error: "That is many changes in an hour. Try again in a little while.",
  },
} as const;

/** The refusal when this account has asked too often in the last hour, else null. */
export function hourlyRefusal(kind: keyof typeof HOURLY, userId: string): Refusal | null {
  const { limit, error } = HOURLY[kind];
  return checkRateLimit(`${kind}:${userId}`, limit, RATE_LIMIT_WINDOW_LONG_MS)
    ? null
    : { ok: false, status: 429, code: "rate-limited", error };
}

export type Refusal = { ok: false; status: number; code: string; error: string; siteId?: string };

function startOfUtcDay(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** One account's share of the day first, then everyone's together. */
export async function dayRefusal(
  userId: string,
  count: typeof countSiteBuildsSince = countSiteBuildsSince,
): Promise<Refusal | null> {
  const since = startOfUtcDay();
  if (!isOperatorId(userId) && (await count(since, userId)) >= FIRST_SITE.buildsPerAccountPerDay)
    return {
      ok: false,
      status: 429,
      code: "account-day-limit",
      error: FIRST_SITE_COPY.limitAccountDay,
    };
  const today = await count(since);
  return today >= FIRST_SITE.buildsPerDay
    ? { ok: false, status: 429, code: "day-limit", error: FIRST_SITE_COPY.limitDay }
    : null;
}

/** May this account have Loki write a new site now? The answer names the way forward. */
export async function mayStartFirstSite(userId: string): Promise<{ ok: true } | Refusal> {
  if (await isDemoUserId(userId))
    return { ok: false, status: 403, code: "demo", error: FIRST_SITE_COPY.demo };
  if (!isOperatorId(userId)) {
    const mine = await sitesLokiWroteFor(userId);
    if (mine.length >= FIRST_SITE.sitesPerAccount)
      return {
        ok: false,
        status: 409,
        code: "has-site",
        error: FIRST_SITE_COPY.limitSites,
        siteId: mine[0]?.siteId,
      };
  }
  return (await dayRefusal(userId)) ?? { ok: true };
}

/** Changes left on a site for this account (null: no limit, the operator). */
export async function changesLeft(userId: string, siteId: string): Promise<number | null> {
  if (isOperatorId(userId)) return null;
  const used = await countSiteBuilds(siteId, "change");
  return Math.max(0, FIRST_SITE.changesPerSite - used);
}

/**
 * The production model call: Groq's strong model, named in the AI ledger and
 * booked to the account whose site it writes. Not asked again per call: how
 * many builds an account may start is decided above, before the first one.
 */
export const siteModelFor =
  (userId: string): AskModel =>
  (system, prompt, { attempt }) =>
    callGroqText(prompt, {
      feature: "site-write",
      payer: { userId, admitted: true },
      systemPrompt: system,
      model: GROQ_STRONG_MODEL,
      maxTokens: 5000,
      temperature: attempt === 0 ? 0.4 : 0.6,
      timeoutMs: 60_000,
    });

function dbSink(buildId: string, siteId: string, userId: string): BuildSink {
  return {
    saveSteps: (steps) => saveSiteBuildSteps(buildId, steps),
    addVersion: async (v) => {
      const added = await addSiteVersion({
        siteId,
        spec: v.spec,
        ...(v.theme !== undefined ? { theme: v.theme } : {}),
        ...(v.settings ? { settings: v.settings } : {}),
        createdBy: userId,
        note: v.note,
      });
      if (added.ok) return { ok: true, n: added.version.n };
      return {
        ok: false,
        reason:
          added.reason === "gone"
            ? "The site is gone."
            : added.issues.map((i) => `${i.path}: ${i.message}`).join("; "),
      };
    },
    finish: (outcome, steps) => finishSiteBuild(buildId, outcome, steps),
  };
}

/** A name as an address label: "Flux Bar & Bookings" → "flux-bar-bookings". */
export function siteSlugFrom(name: string): string {
  return slugifyPreviewName(name).slice(0, 40).replace(/-+$/g, "") || "site";
}

const SLUG_TRIES = 20;

export type Started = {
  ok: true;
  siteId: string;
  projectId: string;
  buildId: string;
  /** Run this after answering (route: `after(run)`). */
  run: () => Promise<void>;
};

/**
 * Make the site (a project, a `sites` row and its skeleton version 1, owned by
 * this account) and the build that will write it. The build runs when the
 * caller calls `run`, after the person has been answered.
 */
export async function startFirstSite(
  userId: string,
  input: { name: string; words: string; profile?: string; fromProject?: string },
  deps: { ask?: AskModel } = {},
): Promise<Started | Refusal> {
  const project = input.fromProject
    ? await getUserProjectByEntityId(userId, input.fromProject)
    : null;
  if (input.fromProject && !project)
    return { ok: false, status: 404, code: "project", error: "Project not found." };
  async function alreadyMade(): Promise<Refusal | null> {
    const existing = project && (await getSiteForProject(project.id));
    return existing
      ? {
          ok: false,
          status: 409,
          code: "has-site",
          error: "This project already has a website.",
          siteId: existing.id,
        }
      : null;
  }
  const existing = await alreadyMade();
  if (existing) return existing;
  const allowed = await mayStartFirstSite(userId);
  if (!allowed.ok) return allowed;
  const base = siteSlugFrom(input.name);
  let made: Awaited<ReturnType<typeof createDataSite>> | null = null;
  for (let n = 1; n <= SLUG_TRIES; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    made = await createDataSite(
      userId,
      { slug, title: input.name.trim() || "New site", note: "Started" },
      { baseDomain: sitesBaseDomain(), existingProjectId: project?.id },
    );
    if (made.ok || made.status !== 409) break;
    const concurrentSite = await alreadyMade();
    if (concurrentSite) return concurrentSite;
  }
  if (!made || !made.ok)
    return {
      ok: false,
      status: made?.status ?? 500,
      code: "address",
      error: made && !made.ok ? made.error : "The site could not be made.",
    };
  const build = await startSiteBuild({
    siteId: made.siteId,
    userId,
    kind: "first",
    request: input.words.trim(),
  });
  const ask = deps.ask ?? siteModelFor(userId);
  const sink = dbSink(build.id, made.siteId, userId);
  return {
    ok: true,
    siteId: made.siteId,
    projectId: made.projectId,
    buildId: build.id,
    run: () => runFirstSiteBuild(input, { ask, sink }),
  };
}

/** A change to a site this account owns. Refused while another build runs. */
export async function startSiteChange(
  userId: string,
  site: Site,
  request: string,
  deps: { ask?: AskModel } = {},
): Promise<{ ok: true; buildId: string; run: () => Promise<void> } | Refusal> {
  if (await isDemoUserId(userId))
    return { ok: false, status: 403, code: "demo", error: FIRST_SITE_COPY.demo };
  const running = await latestSiteBuild(site.id);
  if (running?.status === "running")
    return {
      ok: false,
      status: 409,
      code: "busy",
      error: "Loki is still working on this site. Your change can go in when it is done.",
    };
  const left = await changesLeft(userId, site.id);
  if (left !== null && left <= 0)
    return {
      ok: false,
      status: 409,
      code: "no-changes-left",
      error: FIRST_SITE_COPY.noChangesLeft,
    };
  const day = await dayRefusal(userId);
  if (day) return day;
  const current = await getSiteVersionBody(site.id);
  if (!current) return { ok: false, status: 404, code: "gone", error: "Not found" };
  const earlier = await siteBuildRequests(site.id);
  const build = await startSiteBuild({
    siteId: site.id,
    userId,
    kind: "change",
    request: request.trim(),
  });
  // The contact details went in without a build, so they are in no request:
  // the checker must count them as said, or it would take them off again.
  const contact = contactFacts(contactOf(current.spec as SiteSpec));
  const facts = [...earlier, contact, request.trim()].filter(Boolean).join("\n\n");
  const ask = deps.ask ?? siteModelFor(userId);
  const sink = dbSink(build.id, site.id, userId);
  return {
    ok: true,
    buildId: build.id,
    run: () =>
      runSiteChange(
        { request, current: { spec: current.spec as SiteSpec, theme: current.theme }, facts },
        { ask, sink },
      ),
  };
}

/**
 * Phone, email, address and hours onto a site this account owns, as one new
 * version, at once. No model is asked, so it counts as none of its changes.
 * `keep` leaves the details not named as they are (an agent passing one on);
 * without it the site has exactly these (the form, which shows them all).
 */
export async function saveSiteContact(
  userId: string,
  site: Site,
  contact: SiteContact,
  { keep = false }: { keep?: boolean } = {},
): Promise<{ ok: true; n: number } | Refusal> {
  if (await isDemoUserId(userId))
    return { ok: false, status: 403, code: "demo", error: FIRST_SITE_COPY.demo };
  const running = await latestSiteBuild(site.id);
  // A build saves whole versions of its own: one of them would drop this.
  if (running?.status === "running")
    return {
      ok: false,
      status: 409,
      code: "busy",
      error: "Loki is still working on this site. The details can go in when it is done.",
    };
  const current = await getSiteVersionBody(site.id);
  if (!current) return { ok: false, status: 404, code: "gone", error: "Not found" };
  const spec = current.spec as SiteSpec;
  const lang = (current.settings as { lang?: string } | null)?.lang ?? "en";
  const added = await addSiteVersion({
    siteId: site.id,
    spec: applyContact(spec, keep ? { ...contactOf(spec), ...contact } : contact, lang),
    createdBy: userId,
    note: "Contact details",
  });
  if (added.ok) return { ok: true, n: added.version.n };
  return added.reason === "gone"
    ? { ok: false, status: 404, code: "gone", error: "Not found" }
    : { ok: false, status: 422, code: "invalid", error: FIRST_SITE_COPY.contactFailed };
}
