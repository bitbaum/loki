/**
 * A session that is not running, said the same way wherever it is asked for:
 * tab-inject (a prompt for a tab with no agent), peek-tab (a screen of one).
 *
 * Until now both said yes: tab-inject queued the prompt and answered 200, and
 * the runner failed it later with `no running agent for "Heidi~b1d5bd70"`
 * (4 Dec 2026, a lane that had closed 18 minutes before); peek-tab queued a
 * capture that stayed `pending` for a tab nobody had. The runner's own list of
 * what it runs (lib/runner-tabs) is the answer, and only a runner that has
 * reported recently is believed either way (lib/run-status tabAlive).
 */
import { NextResponse } from "next/server";

export const SESSION_ENDED_CODE = "session-ended";

export function sessionEndedBody(tab: string, action: "send" | "peek") {
  return {
    ok: false,
    code: SESSION_ENDED_CODE,
    tab,
    error: `No agent is running in "${tab}" now, so ${
      action === "send" ? "this prompt was not queued" : "there is no screen to read"
    }.`,
    nextStep:
      "Start a fresh run for the project (POST /api/control/dispatch, or Make it happen), or open the tab from the Terminal page and send the prompt there.",
  };
}

/** The 409 a route answers with when no agent runs in the tab. */
export function sessionEndedResponse(tab: string, action: "send" | "peek"): NextResponse {
  return NextResponse.json(sessionEndedBody(tab, action), { status: 409 });
}
