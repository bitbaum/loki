import { NextResponse } from "next/server";
import { latestImproveRun, recordImproveRun } from "@/db/queries/improve-runs";
import { lokiBusiness } from "@/lib/admin/adapter";
import { isOperatorId } from "@/lib/auth/operator";
import { improveOn } from "@/lib/improve/brief";
import { improveOnce } from "@/lib/improve/run";
import { injectPrompt } from "@/lib/inject-core";
import { RUN_ENGINE } from "@/lib/build-engine/allowance";
import { resolveRunEngine } from "@/lib/build-engine/resolve";
import { getPersonSessionUserId } from "@/lib/session";

const NOT_STARTED = "The run did not start. Check on Compute that a machine is on, then try again.";

/** A session's address inside Loki, from the full link the dispatcher gives. */
function pathOf(url: unknown): string | null {
  try {
    const u = new URL(String(url));
    return u.pathname.startsWith("/terminal") ? u.pathname + u.search : null;
  } catch {
    return null;
  }
}

/**
 * POST /api/admin/improve: the owner's button "Improve this app" (R16.3). The
 * owner's own session only, and only while the switch is on. One run per app;
 * a second press answers with the one that is going.
 */
export async function POST() {
  const userId = await getPersonSessionUserId();
  if (!userId || !isOperatorId(userId) || !improveOn())
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  const app = lokiBusiness.improve;
  try {
    const answer = await improveOnce(app, {
      latest: () => latestImproveRun(userId, app.project),
      ownPlan: async () => {
        const engine = await resolveRunEngine(userId);
        return engine.ok && engine.engine === RUN_ENGINE.OWN;
      },
      start: async (brief) => {
        const { status, body } = await injectPrompt(
          {
            tab: app.project,
            customPrompt: brief,
            title: `Improve ${app.app}`,
            session: "fresh",
            allowHostedFallback: false,
            refuseOfflineQueue: true,
            notifyOnClose: true,
          },
          userId,
        );
        const href = pathOf(body.openUrl);
        if (status >= 300 || typeof body.runId !== "string" || !href) {
          console.error("[improve] not started:", status, body.code ?? "");
          return { error: NOT_STARTED };
        }
        return { runId: body.runId, href };
      },
      record: (run) => recordImproveRun({ userId, project: app.project, ...run }),
    });
    return NextResponse.json(answer, { status: answer.ok ? 200 : 409 });
  } catch (err) {
    console.error("[improve] failed:", err);
    return NextResponse.json({ ok: false, error: NOT_STARTED }, { status: 500 });
  }
}
