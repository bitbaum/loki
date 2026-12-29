/**
 * Raw terminal I/O for the interactive "My machine" terminal: per-keystroke
 * bytes and resizes. Distinct from tab-inject (which is prompt-oriented: line +
 * CR submit semantics) — this writes bytes VERBATIM, no CR, no prompt state.
 *
 * Routing mirrors tab-inject:
 *   - Same box as a live Loki-owned PTY (local dev) → executor directly.
 *   - Otherwise (prod: web app on Hetzner, runner on the user's machine) →
 *     publish a non-durable fast-lane event to the bridge; the runner writes it
 *     into its PTY. NOT pending_commands — a DB row per keystroke is catastrophic.
 */
import { stripTerminalReports } from "@/lib/terminal-reports";
import { NextRequest, NextResponse } from "next/server";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { getApiUserId, getSessionUserId } from "@/lib/session";
import { isHomeTab } from "@/lib/home-terminal";
import { isRuntimeAvailable } from "@/lib/runtime";
import { executor } from "@/lib/agent-execution";
import { workspaceIdFor } from "@/lib/agent-execution/ownership";
import { publishFastLaneEvent } from "@/lib/bridge-publish";
import { sendSessionKeys } from "@/lib/session-keys";
import { getExecutionAccess } from "@/lib/execution-access";
import { clampPtyGeometry } from "@/lib/terminal-viewport";
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { isShellTab, SHELL_KEY_LIMIT } from "@/lib/shell-session";
import { keepShellUnlocked, refusalResponse, requireShellAccess } from "@/lib/shell-access";
import { noteShellActivity } from "@/lib/shell-activity";
import { createWriteOnce } from "@/lib/write-once";
import { checkRateLimit } from "@/lib/rate-limit";
import { createShellSealCache, handleShellKeys } from "@/lib/shell-key-lane";
import { getOpenShellSealState } from "@/db/queries/pending-commands";

/** Per tab, in this process's memory: did the tab's runner say it is sealed. */
const shellTabIsSealed = createShellSealCache(getOpenShellSealState);

/** Writes already taken, so one sent again after a dropped answer is not typed twice. */
const writes = createWriteOnce();
const writeKey = (userId: string, body: z.infer<typeof Body>) =>
  body.kind === "key" && body.id ? `${userId}:${body.tab}:${body.id}` : null;

const Channel = z.enum(BUILDER_CHANNELS);

const Body = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("key"),
    tab: z.string().trim().min(1).max(120),
    data: z.string().min(1).max(4000),
    /** The same write sent again carries the same id (lib/write-once). */
    id: z.string().min(1).max(64).optional(),
    channel: Channel.optional(),
    machineId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    kind: z.literal("resize"),
    tab: z.string().trim().min(1).max(120),
    cols: z.number().int().min(1).max(1000),
    rows: z.number().int().min(1).max(1000),
    channel: Channel.optional(),
    machineId: z.string().trim().min(1).max(120).optional(),
  }),
]);

/**
 * Typing into a plain shell. A different door from an agent's: a signed-in
 * PERSON only (never an agent or runner bearer token), the operator's account,
 * an unlocked shell, an explicit builder (so the keys cannot land on a second
 * machine that happens to hold a tab of the same name), and a rate limit.
 * Keystrokes are never logged or stored, and they travel sealed for that
 * tab's runner (lib/shell-fastlane.ts).
 */
async function postShellInput(req: NextRequest, body: z.infer<typeof Body>) {
  const caller = await requireShellAccess(req, {
    needUnlock: true,
    quiet: true,
    channel: body.channel ?? null,
    tab: body.tab,
  });
  if (caller instanceof NextResponse) return caller;
  if (!body.channel) return refusalResponse("no-channel", 400);
  if (
    !checkRateLimit(`shell-key:${caller.userId}`, SHELL_KEY_LIMIT.limit, SHELL_KEY_LIMIT.windowMs)
  ) {
    return NextResponse.json({ error: "Slow down." }, { status: 429 });
  }
  const geometry = body.kind === "resize" ? clampPtyGeometry(body) : null;
  if (body.kind === "key") {
    // Keys go out sealed for that tab's runner, or not at all
    // (lib/shell-key-lane.ts).
    const once = writeKey(caller.userId, body);
    if (once && !writes.take(once)) {
      return NextResponse.json({ ok: true, mode: "bridge", tab: body.tab });
    }
    const sent = await handleShellKeys({
      userId: caller.userId,
      tab: body.tab,
      channel: body.channel,
      data: body.data,
      deps: { isSealed: shellTabIsSealed, publish: publishFastLaneEvent },
    }).catch((err) => {
      if (once) writes.release(once);
      throw err;
    });
    if (sent.status === 409) {
      if (once) writes.release(once);
      return refusalResponse(sent.code, 409);
    }
    noteShellActivity(caller.userId);
  } else if (geometry) {
    await publishFastLaneEvent({
      kind: "resize",
      u: caller.userId,
      tab: body.tab,
      c: geometry.cols,
      r: geometry.rows,
      ch: body.channel,
      ...(body.machineId ? { m: body.machineId } : {}),
    });
  }
  const res = NextResponse.json({ ok: true, mode: "bridge", tab: body.tab });
  if (body.kind === "key") await keepShellUnlocked(caller, res);
  return res;
}

export async function POST(req: NextRequest) {
  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const body = dataOrResp;
  if (isShellTab(body.tab)) return postShellInput(req, body);

  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // The home terminal is the owner's own Claude Code: keys from a person's
  // browser session only, never from a token a bot holds (lib/home-terminal).
  if (isHomeTab(body.tab) && !(await getSessionUserId())) {
    return NextResponse.json(
      { error: "The home terminal takes keys from its owner's browser only." },
      { status: 403 },
    );
  }

  // A resize is the one payload here that changes the SESSION rather than
  // feeding it — a viewer with a collapsed pane must not reflow a running TUI
  // to one row. Floored at the boundary, not in the client, so an old bundle or
  // any other caller is bound by the same rule.
  const geometry = body.kind === "resize" ? clampPtyGeometry(body) : null;

  // Same-box live PTY (local dev): drive the executor directly — lowest latency,
  // no transport hop. Skip when targeting a specific remote machineId.
  const wsId = workspaceIdFor(userId, body.tab);
  const wsHandle = isRuntimeAvailable() && !body.machineId ? executor.get(wsId) : null;
  if (wsHandle && wsHandle.status !== "exited") {
    if (body.kind === "key") {
      const once = writeKey(userId, body);
      const keys = !once || writes.take(once) ? stripTerminalReports(body.data) : "";
      if (keys) executor.write(wsId, keys);
    } else if (geometry) executor.resize(wsId, geometry.cols, geometry.rows);
    return NextResponse.json({
      ok: true,
      mode: "pty",
      tab: body.tab,
      ...(geometry?.clamped ? { clamped: true } : {}),
    });
  }

  // Otherwise fan out to the runner via the bridge fast lane. Routed by userId,
  // so a user can only drive their own tabs. Optional channel targets cloud
  // box-runner vs desktop Loki Desktop when both are online.
  const ch = body.channel;
  const machineId = body.machineId;
  if (ch === "cloud") {
    const access = await getExecutionAccess(userId);
    if (!access.cloudBuilderAllowed) {
      return NextResponse.json(
        { error: "Loki Cloud is private for this account." },
        { status: 403 },
      );
    }
  }
  if (body.kind === "key") {
    const once = writeKey(userId, body);
    if (!once || writes.take(once)) {
      try {
        await sendSessionKeys(
          userId,
          { tab: body.tab, channel: ch, machineId },
          stripTerminalReports(body.data),
        );
      } catch (err) {
        if (once) writes.release(once);
        throw err;
      }
    }
  } else if (geometry) {
    await publishFastLaneEvent({
      kind: "resize",
      u: userId,
      tab: body.tab,
      c: geometry.cols,
      r: geometry.rows,
      ...(ch ? { ch } : {}),
      ...(machineId ? { m: machineId } : {}),
    });
  }
  return NextResponse.json({
    ok: true,
    mode: "bridge",
    tab: body.tab,
    ...(geometry?.clamped ? { clamped: true } : {}),
  });
}
