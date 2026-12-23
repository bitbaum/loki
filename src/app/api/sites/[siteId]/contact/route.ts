/**
 * PUT /api/sites/[siteId]/contact — how visitors reach the business: phone,
 * email, address, hours. Body: the details as they should be; one left out or
 * empty is taken off the site. Saved at once as one new version, with no model
 * call (lib/sites/contact.ts), so it uses none of the site's changes. Not
 * public until Publish.
 */
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, jsonOk, readJsonBody } from "@/lib/api/route-helpers";
import { siteContactSchema } from "@/lib/sites/contact";
import { hourlyRefusal, saveSiteContact } from "@/lib/sites/first-site";
import { requireSiteOwner } from "@/lib/sites/owner";

export async function PUT(req: NextRequest, { params }: { params: Promise<{ siteId: string }> }) {
  const owned = await requireSiteOwner(params);
  if (owned instanceof NextResponse) return owned;
  const tooMany = hourlyRefusal("site-change", owned.userId);
  if (tooMany) return jsonError(tooMany.error, tooMany.status, { code: tooMany.code });
  const body = await readJsonBody(req, siteContactSchema);
  if (body instanceof NextResponse) return body;
  const saved = await saveSiteContact(owned.userId, owned.site, body);
  if (!saved.ok) return jsonError(saved.error, saved.status, { code: saved.code });
  return jsonOk({ n: saved.n });
}
