import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserByOrangeCatActorId } from "@/db/queries/users";
import { countRecentNewSiteCommands } from "@/db/queries/pending-commands";
import { countSitesCreatedSince } from "@/db/queries/sites";
import { logDebug } from "@/db/queries/debug-logs";
import { readSignedOrangeCatBody } from "@/lib/integrations/orangecat-webhook";
import { requestNewSite } from "@/lib/hosted-runner/provision";
import { APP_URL } from "@/config/brand";
import { FIRST_SITE } from "@/config/first-site";
import { dataSitesEnabled, isDataSiteKind } from "@/lib/sites/kinds";
import { mayStartFirstSite, startWriting } from "@/lib/sites/first-site";

/**
 * The site factory's front door, opened to OrangeCat.
 *
 * ## Why it lives under /api/orangecat/ and not somewhere tidier
 *
 * It does not, in fact, live wherever its author felt like putting it. The
 * proxy matcher in src/proxy.ts exempts the prefix `api/orangecat/` — the
 * self-authenticating receivers that verify their own HMAC — and it does NOT
 * exempt anything else. A route placed under `api/integrations/orangecat/`
 * deploys perfectly, answers 401 to every caller including a correctly signed
 * one, and the 401 comes from the session middleware rather than from the
 * signature check, so it reads exactly like a wrong secret. That is how this
 * route spent its first deploy: live, reachable, and unusable.
 *
 * The path IS the auth decision. A fourth receiver goes here too.
 *
 * The factory has been live on the box for weeks and had no HTTP entry point:
 * the only callers were a CLI and a test, so "OrangeCat asks Loki to
 * build something" could not happen at all. `provision.ts` anticipated this
 * exact caller in its header comment. This route is the door, and deliberately
 * nothing more — every decision it could have re-made (what a valid slug is,
 * which labels are reserved, whether a live client site may be created from a
 * queue) already lives in `requestNewSite`, and a second caller that assembles
 * its own payload is how one path grows a check the other lacks.
 *
 * ## Why HMAC and not a bearer token
 *
 * Loki already has an agent-token rail (`ck_*`), and using it here would
 * have been less code. It would also have been wrong: those tokens carry a
 * PERSON's full operator authority, so OrangeCat holding one would mean every
 * site built for any user was created by George, in George's account, with a
 * credential that also reaches the terminal-injection endpoints.
 *
 * The `x-orangecat-signature` rail both products already run says the right
 * thing instead: this is OrangeCat, the service, acting on behalf of the named
 * actor in the body. Same verification as /api/orangecat/entitlement, same
 * secret, same fail-closed posture when it is unset.
 *
 * ## A site that is only content is written, not just made
 *
 * It used to come back as an empty page saying "This site is being written",
 * and nobody was writing it. The person's `words` (the title, when an older
 * caller sends none) now start the same writer as a first site made on Loki,
 * under the same limits, which are asked BEFORE anything is made: a refusal
 * must not leave an empty site behind. The person is told when it is ready.
 *
 * ## Why it can still refuse a real user
 *
 * The factory creates a repo, a DNS record and a TLS certificate. Those are
 * real, rate-limited, externally-visible resources, so the caller has to be
 * attributable to an account that can be held responsible for them. An OrangeCat
 * actor with no linked Loki user is refused with a 409 the caller can act
 * on, rather than being quietly attributed to the studio's own account — which
 * would turn this into an unmetered repo-and-domain creation primitive reachable
 * from a public "build it" button.
 */

/**
 * A narrowed vocabulary, not the register's full one.
 *
 * `requestNewSite` accepts six kinds and seven statuses because the CLI serves
 * an operator who knows what those words commit the studio to. A remote caller
 * is not that operator: `status: "live"` and `kind: "client-app"` are claims
 * about a customer relationship, and nothing about an automated build
 * establishes one. So the door accepts three kinds and forces the status.
 */
export const REMOTE_KINDS = ["demo", "product", "client-site"] as const;

/**
 * Every site this door creates is `unverified`, and that is not a placeholder.
 * The register's status column is a human claim about whether a site is real,
 * wanted and correct. A machine that just ran a scaffold has established none
 * of those things, and the honest word for that is the one that says so.
 */
export const FORCED_STATUS = "unverified";

/** Sites per account per day. A ceiling on damage, not a business rule. */
export const DAILY_SITE_LIMIT = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

const Body = z.object({
  actorId: z.string().uuid(),
  slug: z.string().trim().min(1).max(63),
  title: z.string().trim().min(1).max(120),
  kind: z.enum(REMOTE_KINDS),
  /** What the site is for, in the person's words: what Loki writes it from. */
  words: z.string().trim().min(1).max(FIRST_SITE.wordsMax).optional(),
  /** Where on OrangeCat this was commissioned from — for attribution, not routing. */
  originUrl: z.string().trim().url().max(500).optional(),
});

const watchUrl = (siteId: string) => `${APP_URL}/sites/${siteId}`;

export async function POST(req: NextRequest) {
  const dataOrResp = await readSignedOrangeCatBody(req, Body, "site provisioning not configured");
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { actorId, slug, title, kind, words, originUrl } = dataOrResp;

  const user = await getUserByOrangeCatActorId(actorId);
  if (!user) {
    return NextResponse.json(
      {
        error: "no linked Loki account",
        // The caller shows this to a person, so it has to name the next step
        // rather than describe the internal state.
        detail:
          "This OrangeCat identity is not linked to a Loki account yet. Sign in to Loki with the same OrangeCat identity once, then try again.",
      },
      { status: 409 },
    );
  }

  // Both kinds of site count: queued apps (commands) and data sites (rows).
  const since = new Date(Date.now() - DAY_MS);
  const recent =
    (await countRecentNewSiteCommands(user.id, since)) +
    (await countSitesCreatedSince(user.id, since));
  if (recent >= DAILY_SITE_LIMIT) {
    return NextResponse.json(
      {
        error: "daily site limit reached",
        detail: `This account has already requested ${recent} sites in the last 24 hours. Each one claims a subdomain (and an app also a repository), so the limit is ${DAILY_SITE_LIMIT} per day.`,
      },
      { status: 429 },
    );
  }

  if (isDataSiteKind(kind) && dataSitesEnabled()) {
    const allowed = await mayStartFirstSite(user.id);
    if (!allowed.ok) {
      const mine = allowed.siteId ? watchUrl(allowed.siteId) : null;
      return NextResponse.json(
        {
          error: allowed.error,
          detail: mine ? `${allowed.error} ${mine}` : allowed.error,
          ...(mine ? { siteId: allowed.siteId, watchUrl: mine } : {}),
        },
        { status: allowed.status },
      );
    }
  }

  const result = await requestNewSite(user.id, { slug, title, kind, status: FORCED_STATUS });
  if (!result.ok) {
    // `detail` is the field OrangeCat shows a person.
    return NextResponse.json(
      { error: result.error, detail: result.error },
      { status: result.status },
    );
  }

  // Attribution is recorded rather than inferred: without it, a register row
  // says a site exists and nothing anywhere says who asked for it or why.
  await logDebug({
    source: "orangecat/site",
    level: "info",
    message: "site provisioning requested from OrangeCat",
    meta: {
      actorId,
      userId: user.id,
      slug,
      kind,
      originUrl,
      ...(result.mode === "data" ? { siteId: result.siteId } : { commandId: result.commandId }),
    },
  }).catch(() => {});

  // A content-only site exists the moment this returns: 201 with the preview,
  // which the engine already answers and which fills in while Loki writes. The
  // free address answers on publish.
  if (result.mode === "data") {
    const writing = await startWriting(user.id, result.siteId, {
      name: title,
      words: words ?? title,
    });
    after(writing.run);
    return NextResponse.json(
      {
        ok: true,
        siteId: result.siteId,
        previewUrl: result.previewUrl,
        // Where its owner follows the writing, changes it and puts it online.
        watchUrl: watchUrl(result.siteId),
        host: result.host,
        url: `https://${result.host}`,
        status: FORCED_STATUS,
      },
      { status: 201 },
    );
  }

  // 202, not 200: the repo, box sync and deploy take minutes, so nothing has
  // been built when this returns. The caller polls the command id.
  return NextResponse.json(
    {
      ok: true,
      commandId: result.commandId,
      host: result.host,
      url: `https://${result.host}`,
      status: FORCED_STATUS,
    },
    { status: 202 },
  );
}
