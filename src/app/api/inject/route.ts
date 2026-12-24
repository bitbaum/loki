/**
 * Thin HTTP boundary over the inject core (SSOT in src/lib/inject-core.ts).
 * Parses the body, authenticates, logs the unauthenticated case (needs the
 * request headers), then delegates to injectPrompt() — the same dispatcher the
 * Loki messages route calls in-process, so the two never drift.
 */
import { BUILDER_CHANNELS } from "@/lib/constants/statuses";
import { MESSAGE_MAX_CHARS } from "@/lib/message-length";
import { NextRequest, NextResponse } from "next/server";
import { ORCHESTRATION_ADAPTER_IDS } from "@/lib/orchestration";
import { getApiActor } from "@/lib/session";
import { readJsonBody, z } from "@/lib/api/route-helpers";
import { AttachmentsField, foldAttachmentsIntoPrompt } from "@/lib/composer-attachments";
import { logDebug } from "@/db/queries/debug-logs";
import { setCommandPriority } from "@/db/queries/dispatch-priority";
import { DISPATCH_PRIORITY, statedPriority } from "@/lib/dispatch-priority";
import { injectPrompt } from "@/lib/inject-core";
import { shouldAnnounceOnClose } from "@/lib/orchestration/notify-close-format";

const InjectBody = z
  .object({
    tab: z.string().min(1).max(80),
    promptKey: z.string().optional(),
    customPrompt: z.string().max(MESSAGE_MAX_CHARS).optional(),
    /** Screenshots and text files staged in the composer — see
     *  lib/composer-attachments for why an image becomes text before it ships. */
    attachments: AttachmentsField,
    adapter: z.enum(ORCHESTRATION_ADAPTER_IDS).optional(),
    runId: z.string().uuid().optional(),
    // Chat-originated dispatches (Loki's fleet skill) ask for the outcome to be
    // pushed back to chat on close — see lib/orchestration/notify-close.ts.
    notifyOnClose: z.boolean().optional(),
    // Its place in the queue (lib/dispatch-priority). "hotfix": production is
    // broken, before everything. "automated": say so when no person asked,
    // whatever the sign-in. Absent: decided from who is calling.
    priority: z.enum([DISPATCH_PRIORITY.HOTFIX, DISPATCH_PRIORITY.AUTOMATED]).optional(),
    // "fresh": a new session in its own worktree for this one prompt, closed
    // when it reports; never the project's shared session (inject-core).
    session: z.enum(["shared", "fresh"]).optional(),
    // "cloud": the always-on builder; "local": the owner's own computer.
    // Wins over the project's stored choice unless the project can only run
    // on one of them. Unknown keys are dropped silently by zod, so a caller
    // asking for cloud used to get the stored builder without a word.
    builderChannel: z.enum(BUILDER_CHANNELS).optional(),
    // The model the session starts on: given to the CLI at spawn (`--model`),
    // never typed as `/model`, which rewrites the builder's shared default.
    // Absent: the project's stored choice, then — for the owner — the
    // strongest model the builder offers (lib/session-model).
    model: z.string().trim().min(1).max(80).optional(),
    // What the session is called on its tab ("Heidi · drills and verb
    // forms"). `name` is the same thing under its CLI spelling.
    title: z.string().trim().min(1).max(80).optional(),
    name: z.string().trim().min(1).max(80).optional(),
    // The CLI's own conversation to continue, when the caller knows it.
    sessionId: z
      .string()
      .trim()
      .min(8)
      .max(80)
      .regex(/^[0-9a-z-]+$/i)
      .optional(),
  })
  .refine((d) => d.promptKey || d.customPrompt, { message: "promptKey or customPrompt required" });

export async function POST(req: NextRequest) {
  const dataOrResp = await readJsonBody(req, InjectBody);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const { tab, promptKey, adapter, runId, notifyOnClose, attachments, session, builderChannel } =
    dataOrResp;
  const { model, sessionId, priority } = dataOrResp;
  const title = dataOrResp.title ?? dataOrResp.name;
  const actor = await getApiActor();
  const userId = actor?.userId ?? null;
  if (!userId) {
    // Session-expiry / unauthenticated path. This is the most likely
    // server-side root cause of the "I sent something but it isn't here"
    // mobile incident — a long-lived mobile tab whose JWT lapsed, the
    // client throws and surfaces the inline error (post-9c2525c), and
    // forensics need the server-side counterpart to correlate. Body has
    // already parsed at this point, so a 401 here is a real user attempt
    // (random bots fail readJsonBody → 400 above, never reach this line).
    logDebug({
      source: "api/inject",
      level: "warn",
      message: "Unauthenticated inject attempt — likely session expiry",
      meta: {
        tab,
        adapter: adapter ?? "claude",
        hasPromptKey: !!promptKey,
        hasCustomPrompt: !!dataOrResp.customPrompt,
        customPromptLen: dataOrResp.customPrompt?.length ?? 0,
        userAgent: req.headers.get("user-agent")?.slice(0, 200) ?? null,
        referer: req.headers.get("referer") ?? null,
      },
    });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Screenshots become text before anything downstream sees the prompt, so the
  // agent, prompt history and Activity all record the same instruction. After
  // the account is known: a model reads them, and that account pays.
  const customPrompt = dataOrResp.customPrompt
    ? await foldAttachmentsIntoPrompt(userId, dataOrResp.customPrompt, attachments)
    : dataOrResp.customPrompt;

  // A person clicked Send and may well close the tab — announce the outcome.
  // A Bearer token is a runner or a scheduled loop, and announcing every one of
  // those is what "UI dispatches stay silent" was originally protecting against.
  // An explicit value in the body still wins, so a caller can opt either way.
  const announce = shouldAnnounceOnClose(actor, notifyOnClose);

  const { status, body } = await injectPrompt(
    {
      tab,
      promptKey,
      customPrompt,
      adapter,
      runId,
      notifyOnClose: announce,
      session,
      ...(builderChannel ? { builderChannel } : {}),
      ...(model ? { model } : {}),
      ...(title ? { title } : {}),
      ...(sessionId ? { sessionId } : {}),
    },
    userId,
  );
  const rank = statedPriority({ priority, prompt: customPrompt });
  if (rank && typeof body.commandId === "string") {
    await setCommandPriority(userId, body.commandId, rank);
  }
  return NextResponse.json(body, { status });
}
