import { NextResponse, type NextRequest } from "next/server";
import { getUserProjects } from "@/db/queries/user-projects";
import { getSelfImprovementTarget } from "@/db/queries/frontier";
import { getApiUserId } from "@/lib/session";
import { readAppsConf } from "@/lib/register/apps-conf";
import { buildFleetRegister } from "@/lib/register/build";
import { loadPublicRegisterRows } from "@/lib/register/load-fleet-page";
import { registerInput } from "@/lib/register/project-input";
import {
  fullRegisterPayload,
  mayReadFullRegister,
  publicRegisterPayload,
} from "@/lib/register/public-register";
import { solonClaims } from "@/lib/register/solon";

/**
 * GET /api/fleet/register: the studio's projects, joined across every surface.
 *
 * Two answers, decided by who asks:
 *
 * - Signed out (or signed in as anyone but the owner): exactly what /fleet
 *   shows. The rows whose owner listed them, with the fields /fleet renders,
 *   from the same loader as the page (src/lib/register/load-fleet-page.ts).
 *   No description: listing a project is not a yes for its free text, and
 *   nothing records that yes yet. Cacheable.
 *
 * - The owner (session or their own `ck_` agent token) or the box's control
 *   bearer (CRON_SECRET): the owner's whole register, listed or not, with every
 *   field. Never cached by anyone in between.
 *
 * Until 2026-12-02 everyone got the second answer. It carried rows /fleet hides
 * and descriptions that were internal briefs; scripts/test/fleet-register-public.ts
 * pins that it cannot again.
 */
export const dynamic = "force-dynamic";

/** The two answers differ by credential, so a shared cache must key on it. */
const VARY = "Authorization, Cookie";

export async function GET(req: NextRequest) {
  const owner = await getSelfImprovementTarget();
  const full = mayReadFullRegister({
    callerUserId: await getApiUserId(),
    ownerUserId: owner?.userId ?? null,
    authorization: req.headers.get("authorization"),
    cronSecret: process.env.CRON_SECRET,
  });
  const generatedAt = new Date().toISOString();

  if (!full) {
    const { rows, solonChecked } = await loadPublicRegisterRows();
    return NextResponse.json(publicRegisterPayload(rows, { solonChecked, generatedAt }), {
      headers: {
        "Cache-Control": "public, max-age=300, stale-while-revalidate=3600",
        Vary: VARY,
      },
    });
  }

  if (!owner) {
    return NextResponse.json(
      { error: "no owner resolved" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
  const [projects, solon] = await Promise.all([getUserProjects(owner.userId), solonClaims()]);
  const rows = buildFleetRegister(projects.map(registerInput), readAppsConf(), solon.claims, {
    // The owner's own view: unconsented client work included.
    audience: "operator",
  });
  return NextResponse.json(
    fullRegisterPayload(rows, { solonChecked: solon.checked, generatedAt }),
    {
      headers: { "Cache-Control": "private, no-store", Vary: VARY },
    },
  );
}
