import { createHmac, timingSafeEqual } from "node:crypto";
import { OWNER_DENIED_HASH, OWNER_PASS_HASH_KEY, ownerSiteUrl } from "../../../widget/owner-pass";
import type { HostedApp } from "@/lib/register/apps-conf";
import { hostedApps } from "@/lib/project-domains";
import { expandWidgetOrigins } from "@/lib/widget/origin";

/**
 * The owner's pass for their own site's widget.
 *
 * The widget is anonymous by design — it posts cross-origin with a public
 * token — so a note from the owner looked exactly like one from a stranger and
 * waited in the inbox for the owner to come back to Loki and press Implement
 * on their own words. Loki's "Open your site" link carries this pass in the URL
 * fragment (never sent to any server); the widget keeps it for that site and
 * sends it with each note, and ingest starts the fix straight away.
 *
 * Scoped to one project and one owner, and it expires. What it grants is
 * exactly what the owner could do with one click in Loki: start an agent on
 * that project with that note.
 */

const OWNER_PASS_TTL_MS = 90 * 24 * 60 * 60 * 1000;

function secret(): string {
  const value = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  if (!value) throw new Error("AUTH_SECRET is required for owner passes");
  return value;
}

function signature(payload: string): string {
  // Domain-separated from the claim token, which signs with the same secret.
  return createHmac("sha256", secret()).update(`feedback-owner:${payload}`).digest("base64url");
}

export function createOwnerPass(projectId: string, userId: string, now = Date.now()): string {
  const payload = `${projectId}.${userId}.${now + OWNER_PASS_TTL_MS}`;
  return `${payload}.${signature(payload)}`;
}

export function verifyOwnerPass(
  pass: string,
  now = Date.now(),
): { projectId: string; userId: string } | null {
  const [projectId, userId, expiresRaw, supplied] = pass.split(".");
  if (!projectId || !userId || !expiresRaw || !supplied || !/^\d+$/.test(expiresRaw)) return null;
  if (Number(expiresRaw) < now) return null;
  const expected = signature(`${projectId}.${userId}.${expiresRaw}`);
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? { projectId, userId } : null;
}

/**
 * Where "This is my site — let Loki watch" may send the owner back to, with a
 * pass in the fragment. Only a page on the project's OWN site: anything else
 * is an open redirect that hands a working pass to whoever wrote the link.
 *
 * "Own site" is the same answer the widget's origin check gives
 * (expandWidgetOrigins): the origins listed for the project, every other
 * address of its hosted site, and its registered domains
 * (src/lib/project-domains.ts), so a site that moved to its own domain
 * (heidi.orangecat.ch to fragheidi.ch) gets its owner back there. Only an
 * exactly listed origin may be http:; what the expansion adds is https only,
 * never localhost or an IP.
 * Returns the URL to redirect to, or null to refuse.
 */
export function ownerReturnUrl(
  raw: string | null,
  allowedOrigins: string[],
  sources: { apps?: readonly HostedApp[]; registeredDomains?: Iterable<string> } = {},
): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (allowedOrigins.includes(url.origin)) return url.href;
  const allowed = expandWidgetOrigins(
    allowedOrigins,
    sources.apps ?? hostedApps(),
    sources.registeredDomains ?? [],
  );
  return allowed.has(url.origin) ? url.href : null;
}

// The fragment key and the link shape are defined once, on the widget's side.
export { OWNER_DENIED_HASH, OWNER_PASS_HASH_KEY, ownerSiteUrl };
