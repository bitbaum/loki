/**
 * A data site's own domain (ADR-0001 D3).
 *
 *   GET    ?domain=camille.ch   the records to set, and whether they are set (changes nothing)
 *   POST   { domain }           DNS points here → the domain is the site's (and www.<domain> if it points here too)
 *   DELETE { domain }           release it
 *
 * For a site that is a row, a domain is a row too: no box script, no Caddy
 * edit, no reload. The engine serves any host in site_domains with a
 * verified_at, and Caddy's on-demand ask lets the certificate be issued on
 * the first visit. Same DNS rule and wording as the app path
 * (lib/site-domain.ts): a domain that does not resolve to the box is refused,
 * with the records to set, because Caddy would otherwise retry a failing
 * certificate for hours.
 */
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { readJsonBody } from "@/lib/api/route-helpers";
import {
  listSiteDomains,
  removeSiteDomain,
  siteDomainOwner,
  verifySiteDomain,
} from "@/db/queries/sites";
import { readAppsConf } from "@/lib/register/apps-conf";
import { checkOwnDomain } from "@/lib/site-domain-attach";
import { isApexDomain, normalizeOwnDomain } from "@/lib/site-domain";
import { requireSiteOwner } from "@/lib/sites/owner";

type Ctx = { params: Promise<{ siteId: string }> };
const Body = z.object({ domain: z.string().trim().min(1).max(253) });

/** An app on the box already answers on this host. */
function heldByAnApp(host: string): string | null {
  return readAppsConf().find((app) => app.domains.includes(host))?.name ?? null;
}

export async function GET(req: NextRequest, { params }: Ctx) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const raw = req.nextUrl.searchParams.get("domain");
  if (!raw) return NextResponse.json({ domains: await listSiteDomains(owned.site.id) });
  const parsed = normalizeOwnDomain(raw);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  return NextResponse.json(await checkOwnDomain(parsed.domain, owned.site.slug));
}

export async function POST(req: NextRequest, { params }: Ctx) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const parsed = normalizeOwnDomain(body.domain);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const domain = parsed.domain;

  const app = heldByAnApp(domain);
  if (app)
    return NextResponse.json(
      { error: `${domain} is already the address of ${app}.` },
      { status: 409 },
    );
  const holder = await siteDomainOwner(domain);
  if (holder && holder !== owned.site.id) {
    return NextResponse.json(
      { error: `${domain} is already another site's address.` },
      { status: 409 },
    );
  }

  const check = await checkOwnDomain(domain, owned.site.slug);
  if (!check.verdict.ready) {
    return NextResponse.json(
      { error: check.verdict.detail, records: check.records, ready: false },
      { status: 409 },
    );
  }
  await verifySiteDomain(owned.site.id, domain);
  const attached = [domain];

  // www.<apex> comes along when it points here too; it is never required.
  if (isApexDomain(domain)) {
    const www = `www.${domain}`;
    const wwwCheck = await checkOwnDomain(www, owned.site.slug);
    const wwwHolder = await siteDomainOwner(www);
    if (
      wwwCheck.verdict.ready &&
      !heldByAnApp(www) &&
      (!wwwHolder || wwwHolder === owned.site.id)
    ) {
      await verifySiteDomain(owned.site.id, www);
      attached.push(www);
    }
  }
  return NextResponse.json({
    ok: true,
    attached,
    url: `https://${domain}`,
    domains: await listSiteDomains(owned.site.id),
  });
}

export async function DELETE(req: NextRequest, { params }: Ctx) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const body = await readJsonBody(req, Body);
  if (body instanceof NextResponse) return body;
  const parsed = normalizeOwnDomain(body.domain);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const removed = await removeSiteDomain(owned.site.id, parsed.domain);
  return removed
    ? NextResponse.json({ ok: true, domains: await listSiteDomains(owned.site.id) })
    : NextResponse.json({ error: "Not found" }, { status: 404 });
}
