/**
 * GET /api/control/session-index/<id>/transcript?last=N — the end of a
 * session's conversation, read by its builder from the CLI's own log file.
 * `<id>` is the index id ("cloud:Heidi~8ff7d94e") or the tab. Browser session
 * or `ck_` token.
 *
 * Durable: the answer is kept with the read, so a session whose PTY is gone
 * still answers with the last copy (`live: false`, `asOf`). Nothing here is
 * logged, and what looks like a secret is masked on the builder before it
 * leaves (lib/session-transcript filterSecrets).
 */
import { NextRequest, NextResponse } from "next/server";
import { getApiActor } from "@/lib/session";
import { mayPeekTab } from "@/lib/peek-access";
import { findSession } from "@/lib/session-index-load";
import {
  enqueuePendingCommand,
  getCommandById,
  getLatestTranscriptRead,
} from "@/db/queries/pending-commands";
import { clampTranscriptLast, parseTranscriptRead } from "@/lib/session-transcript";
import { isTranscriptProvider } from "@/lib/transcript-providers";
import type { RunnerChannel } from "@/db/schema/pending-commands";

export const dynamic = "force-dynamic";

/** A read this recent is the answer; no second trip to the builder. */
const FRESH_MS = 15_000;
const WAIT_MS = 8_000;
const POLL_MS = 400;

const noStore = { headers: { "Cache-Control": "no-store" } };

type Stored = Awaited<ReturnType<typeof getLatestTranscriptRead>>;

function answer(row: NonNullable<Stored>, live: boolean) {
  const result = row.result as { ok?: boolean; text?: string } | null;
  const read = result?.ok ? parseTranscriptRead(result.text) : null;
  if (!read) return null;
  return NextResponse.json(
    {
      status: "done",
      live,
      asOf: (row.executedAt ?? row.createdAt).toISOString(),
      provider: read.provider,
      sessionId: read.sessionId,
      items: read.items,
    },
    noStore,
  );
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getApiActor();
  if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const session = await findSession(actor.userId, decodeURIComponent(id));
  const tab = session?.tab;
  if (!session || !tab || !mayPeekTab(tab, actor.via)) {
    return NextResponse.json(
      { error: "No such session", code: "session-not-found" },
      { status: 404 },
    );
  }
  const last = clampTranscriptLast(new URL(req.url).searchParams.get("last"));

  const newest = await getLatestTranscriptRead(actor.userId, tab, { answeredOnly: true });
  if (newest?.executedAt && Date.now() - newest.executedAt.getTime() < FRESH_MS) {
    const fresh = answer(newest, session.liveness === "live_pty");
    if (fresh) return fresh;
  }

  // Ask the session's builder. It reads the log file, not the screen, so it
  // answers for a lane whose PTY has ended as long as its folder is there.
  const provider = isTranscriptProvider(session.provider) ? session.provider : undefined;
  const commandId = await enqueuePendingCommand({
    userId: actor.userId,
    type: "peek_tab",
    payload: {
      tab,
      channel: session.machine as RunnerChannel,
      transcript: {
        last,
        ...(provider ? { provider } : {}),
        ...(session.folder ? { dir: session.folder } : {}),
      },
    },
  });
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, POLL_MS));
    const cmd = await getCommandById(commandId);
    if (!cmd?.executedAt) continue;
    const done = answer(cmd, session.liveness === "live_pty");
    if (done) return done;
    break;
  }
  // The builder did not answer in time (or is an older one that sends the
  // screen instead): the last copy kept, said as such.
  const kept = newest ? answer(newest, false) : null;
  if (kept) return kept;
  return NextResponse.json(
    {
      status: "pending",
      error: "The builder has not answered yet. Ask again in a moment.",
      code: "transcript-pending",
    },
    { status: 202, ...noStore },
  );
}
