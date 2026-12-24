import { isOperatorUser } from "@/lib/auth/operator";
import { classifyExecutionFailure, EXECUTION_STATUS } from "@/lib/execution-status";
import { isBareConfirmation, offeredCommand } from "@/lib/loki/confirmation";
import { holdBuildLine } from "@/lib/loki/build-line";
import { compactTurnHistory, enrichLokiTurn } from "@/lib/loki/turn-enrichment";
import { nameThreadSoon } from "@/lib/loki/name-thread";
import { conversationDispatchPrompt } from "@/lib/loki/dispatch-context";
/**
 * The Loki core: turn a human message into one of three outcomes and persist
 * the whole exchange. Steps (docs/loki-command-surface.md §3–§4):
 *   1. persist the user turn
 *   2. resolveCommand() — the SHARED resolver (src/lib/command-resolve.ts)
 *   3a. command + projectKey  → dispatch into the project session via injectPrompt(),
 *                               persist an assistant "dispatch" turn
 *   3b. chat                  → ask Loki via askLoki(), persist an assistant "chat" turn
 *   3c. command, no project   → answer as 3b, with an offer to run it on a
 *                               project under the answer (meta.runOffer) —
 *                               never a blocking "which project?" turn
 *
 * Dispatch + chat call the shared cores (inject-core / loki-core) in-process —
 * the same SSOT the /api/inject and /api/loki routes wrap. No self-HTTP.
 */
import { type NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { readIdParam, readJsonBody, z, isUniqueViolation } from "@/lib/api/route-helpers";
import {
  countActiveProjects,
  createUserProject,
  getUserProjects,
} from "@/db/queries/user-projects";
import { getUserById } from "@/db/queries/users";
import {
  getConversationWithMessages,
  addMessage,
  saveConversationImages,
  updateConversationProjects,
  updateConversationTitle,
  deriveConversationTitle,
  DEFAULT_CONVERSATION_TITLE,
} from "@/db/queries/conversations";
import type { Conversation, ConversationMessage } from "@/db/schema/conversations";
import { conversationImagePath } from "@/lib/loki/message-images";
import {
  resolveCommand,
  isGenericDevelopHandoff,
  isPlainQuestion,
  type CommandResolution,
} from "@/lib/command-resolve";
import { injectPrompt } from "@/lib/inject-core";
import { askLoki } from "@/lib/loki-core";
import { isTimeZone } from "@/lib/agent/now-line";
import { pickProvenance } from "@/lib/loki/provenance";
import { readReplies } from "@/lib/loki/replies";
import { enqueueProposalFromMessage } from "@/lib/actions/enqueue-proposal";
import { ORCHESTRATION_ADAPTER_IDS, type AdapterId } from "@/lib/orchestration";
import {
  MAX_ATTACHMENTS,
  AttachmentBodySchema,
  attachmentNoteLabel,
  normalizeAttachment,
  renderTextAttachments,
  type Attachment,
} from "@/lib/loki/attachments";
import { stageForAgent } from "@/lib/composer-attachments";
import { describeAttachedImages } from "@/lib/loki/vision";
import { dispatchAssistantContent } from "@/lib/dispatch-status";
import { isBuilderChannel } from "@/lib/constants/statuses";
import { buildLokiChatPrompt, resolveLokiChatProjectKey } from "@/lib/loki/chat-context";
import {
  projectMentionedIn,
  projectShownInScreenshot,
  unknownProjectMention,
} from "@/lib/project-mention";
import {
  formatProjectList,
  isBusinessPlanRequest,
  isDevelopAllFleetRequest,
  isMoveForwardRequest,
  isListProjectsQuery,
  parseCreateProjectRequest,
  parseProfileUpdateRequest,
  projectNameFromConversationTitle,
  resolveFleetCommandProjectKey,
} from "@/lib/loki-fleet-commands";
import {
  formatBusinessPlanReply,
  formatProfileUpdateReply,
  proposeLokiProfileUpdate,
  runLokiBusinessPlan,
} from "@/lib/loki/project-mutations";
import { formatFleetKickReply, kickFleet } from "@/lib/fleet-kick";
import { resolveDispatchTargets, shouldAskForProject } from "@/lib/loki/dispatch-targets";
import { dispatchCommandToProjects, formatMultiDispatchReply } from "@/lib/loki/multi-dispatch";
import {
  DEFAULT_VISION_QUESTION,
  shouldDispatchScreenshot,
  screenshotDispatchIntentId,
  screenshotDispatchPrompt,
} from "@/lib/loki/screenshot-dispatch";
import { getProjectLimit } from "@/lib/plan";
import {
  parseStickyNoteRequest,
  formatStickyAddReply,
  formatStickyListReply,
} from "@/lib/loki/sticky-note";
import { projectTitle } from "@/lib/project-display";
import { keepIdea } from "@/db/queries/ideas";
import { saysIdea } from "@/lib/ideas/rules";
import { createCapture, listCaptures, countCaptures } from "@/db/queries/captures";
import { NO_PLACE_FOR_CODE } from "@/lib/no-place-for-code";
import { sseResponse } from "@/lib/api/sse";
import { encodeLokiEvent, type LokiStreamEvent, type WireMessage } from "@/lib/loki/stream";

const Body = z
  .object({
    text: z.string().trim().max(4000),
    // Short label for a generated request; the full text remains model input.
    displayText: z.string().trim().min(1).max(240).optional(),
    selectedProjects: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
    agent: z.enum(ORCHESTRATION_ADAPTER_IDS).optional(),
    model: z.string().trim().min(1).max(60).optional(),
    attachments: z.array(AttachmentBodySchema).max(MAX_ATTACHMENTS).optional(),
    dispatchOnly: z.boolean().optional(),
    // Force the chat path, skipping the command classifier. The proactive
    // fleet-review starters are definitionally analysis/Q&A, not "run work on a
    // project" — without this the classifier can misread "review my fleet" as a
    // command and return a needs-project picker instead of Loki's answer.
    chatOnly: z.boolean().optional(),
    // "free": answer on Loki's free chain this once, even with own keys set —
    // the one-tap way out under a turn the person's own model failed.
    pool: z.enum(["free"]).optional(),
    // Where the person's device is, so the answer's times are on their clock.
    timeZone: z.string().trim().max(64).refine(isTimeZone).optional().catch(undefined),
  })
  .superRefine((data, ctx) => {
    const hasAttach = (data.attachments?.length ?? 0) > 0;
    if (!data.text.trim() && !hasAttach) {
      ctx.addIssue({
        code: "custom",
        message: "Message text or an attachment is required.",
        path: ["text"],
      });
    }
  });

type DispatchOpts = {
  userId: string;
  conversationId: string;
  existing: { conversation: Conversation; messages: ConversationMessage[] };
  projectKey: string;
  prompt: string;
  sourceText: string;
  intentId: string | null;
  attachmentSuffix: string;
  agent?: AdapterId;
  model?: string;
  attachments?: Attachment[];
  /** Said after the dispatch line when Loki chose the project itself, so a
   *  guess is never presented as something the person picked. */
  projectNote?: string;
};

async function buildAttachmentSuffix(
  attachments: Attachment[] | undefined,
  userText: string,
): Promise<string> {
  const normalized = attachments ?? [];
  const images = normalized.filter(
    (a): a is Extract<Attachment, { kind: "image" }> => a.kind === "image",
  );
  const vision = await describeAttachedImages(images, userText);
  return renderTextAttachments(normalized) + vision;
}

async function persistDispatch(opts: DispatchOpts): Promise<ConversationMessage> {
  const taskPrompt = conversationDispatchPrompt(
    opts.prompt,
    opts.sourceText,
    opts.projectKey,
    opts.existing.messages,
  );
  // A screenshot reaches the agent AS AN IMAGE (it opens the file and sees the
  // pixels), the same way the session box sends one. The vision model's
  // description stays for the chat's own use — choosing the project, answering
  // in the thread — but the agent no longer builds from a paraphrase of a
  // picture: "the text is cramped" did not survive that hand-off (2026-10-18).
  const staged = stageForAgent(taskPrompt, opts.attachments ?? []);
  const agentTask = staged.images.length ? staged.prompt : taskPrompt + opts.attachmentSuffix;
  const useIntentKey =
    taskPrompt === opts.prompt &&
    Boolean(opts.intentId) &&
    isGenericDevelopHandoff(opts.sourceText) &&
    !(opts.attachments && opts.attachments.length > 0);
  const inject = await injectPrompt(
    useIntentKey
      ? {
          tab: opts.projectKey,
          promptKey: opts.intentId!,
          adapter: opts.agent,
          // No `model`: the composer's picker lists LOKI's chat chain (Groq /
          // OpenRouter ids). Handing one to a project agent made Claude Code
          // launch with a model name it does not have; the agent keeps its
          // project's own model preference instead.
          // A person typed this: tell them how it ended, in this thread.
          notifyOnClose: true,
          conversationId: opts.conversationId,
        }
      : {
          tab: opts.projectKey,
          customPrompt: agentTask,
          ...(staged.images.length ? { attachments: staged.images } : {}),
          adapter: opts.agent,
          notifyOnClose: true,
          conversationId: opts.conversationId,
        },
    opts.userId,
  );
  const ok = inject.status < 400;
  const dispatchInput = {
    ok,
    mode: typeof inject.body.mode === "string" ? inject.body.mode : null,
    warning: typeof inject.body.warning === "string" ? inject.body.warning : null,
    runnerConnected:
      typeof inject.body.runnerConnected === "boolean" ? inject.body.runnerConnected : null,
    // Validate against the union rather than trusting the string: meta is
    // persisted and replayed months later, and an unknown channel would index
    // the name map to undefined and quietly drop the builder from the label.
    channel: isBuilderChannel(inject.body.channel) ? inject.body.channel : null,
    reroutedFrom: isBuilderChannel(inject.body.reroutedFrom) ? inject.body.reroutedFrom : null,
    builderUpdating: inject.body.builderUpdating === true,
    queuedBehind: inject.body.queuedBehind === true,
  };
  // Identifiers the transcript footer polls to show LIVE dispatch status
  // (queued → picked up → ran/failed) instead of a frozen "starting shortly".
  // commandId is present only for queued (cloud-drained) dispatches; runId
  // tracks the underlying orchestration run.
  const commandId = typeof inject.body.commandId === "string" ? inject.body.commandId : null;
  const runId = typeof inject.body.runId === "string" ? inject.body.runId : null;
  // Saved and waiting for Loki is not a failure, and is said in the one
  // sentence every surface uses (lib/execution-status) — never "Could not
  // dispatch… Injection failed…" to a person who did nothing wrong.
  const injectError = typeof inject.body.error === "string" ? inject.body.error : null;
  // The AI tool cannot start now: held, with the choice under the answer (R70).
  if (inject.body.code === "tool-choice" && injectError) {
    return addMessage(opts.conversationId, {
      role: "assistant",
      kind: "chat",
      content: injectError,
      meta: {
        projectKey: opts.projectKey,
        queuedActionId: inject.body.queuedActionId,
        queuedActionTitle: inject.body.queuedActionTitle,
      },
    });
  }
  const queuedCode = ok
    ? null
    : (classifyExecutionFailure(injectError) ??
      classifyExecutionFailure(typeof inject.body.code === "string" ? inject.body.code : null));
  const content = ok
    ? dispatchAssistantContent(opts.projectKey, dispatchInput) +
      (typeof inject.body.agentNotice === "string" ? `\n\n${inject.body.agentNotice}` : "") +
      (opts.projectNote ? `\n\n${opts.projectNote}` : "")
    : queuedCode
      ? `${EXECUTION_STATUS[queuedCode].label}. ${EXECUTION_STATUS[queuedCode].line}`
      : inject.body.code === NO_PLACE_FOR_CODE
        ? `${injectError} ${inject.body.nextUrl}`
        : `Could not start ${opts.projectKey}: ${injectError ?? "it did not start"}`;
  const assistant = await addMessage(opts.conversationId, {
    role: "assistant",
    kind: "dispatch",
    content,
    meta: {
      projectKey: opts.projectKey,
      intentId: opts.intentId,
      ok,
      ...(queuedCode ? { status: queuedCode } : {}),
      mode: dispatchInput.mode,
      warning: dispatchInput.warning,
      runnerConnected: dispatchInput.runnerConnected,
      channel: dispatchInput.channel,
      reroutedFrom: dispatchInput.reroutedFrom,
      agent: opts.agent ?? (typeof inject.body.agent === "string" ? inject.body.agent : null),
      model: opts.model ?? null,
      commandId,
      runId,
    },
  });
  if (!opts.existing.conversation.projectKeys.includes(opts.projectKey)) {
    await updateConversationProjects(opts.userId, opts.conversationId, [
      ...opts.existing.conversation.projectKeys,
      opts.projectKey,
    ]);
  }
  return assistant;
}

/** Everything one turn of the conversation is answered from. */
type TurnContext = {
  userId: string;
  conversationId: string;
  existing: { conversation: Conversation; messages: ConversationMessage[] };
  text: string;
  currentTitle: string;
  projects: Awaited<ReturnType<typeof getUserProjects>>;
  projectNames: string[];
  selectedProjects: string[];
  agent?: AdapterId;
  model?: string;
  pool?: "free";
  attachments?: Attachment[];
  attachmentSuffix: string;
  hasImages: boolean;
  chatOnly: boolean;
  timeZone?: string;
};

type Emit = (event: LokiStreamEvent) => void;

/** A fast path answers the turn, or returns null to let the next one look. */
type TurnHandler = (ctx: TurnContext) => Promise<ConversationMessage | null>;

/** Add this project to the thread's project list if it isn't there yet. */
async function linkProject(ctx: TurnContext, projectKey: string) {
  if (ctx.existing.conversation.projectKeys.includes(projectKey)) return;
  await updateConversationProjects(ctx.userId, ctx.conversationId, [
    ...ctx.existing.conversation.projectKeys,
    projectKey,
  ]);
}

async function linkProjects(ctx: TurnContext, projectKeys: string[]) {
  if (projectKeys.length === 0) return;
  const merged = [...new Set([...ctx.existing.conversation.projectKeys, ...projectKeys])];
  await updateConversationProjects(ctx.userId, ctx.conversationId, merged);
}

const listProjectsTurn: TurnHandler = async (ctx) => {
  if (ctx.chatOnly || !isListProjectsQuery(ctx.text)) return null;
  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: formatProjectList(ctx.projects),
    meta: { source: "fleet-list" },
  });
};

/** Sticky-note fast path — "add X to my list" / "note that X" / "what's on my
 *  list" is a task for the OPERATOR, not an agent. It must land on the sticky
 *  note (captures, rendered on /today), never be misread as a dispatch. */
const stickyNoteTurn: TurnHandler = async (ctx) => {
  const sticky = ctx.chatOnly ? null : parseStickyNoteRequest(ctx.text);
  if (!sticky) return null;
  let content: string;
  if (sticky.kind === "add") {
    await createCapture(ctx.userId, sticky.body);
    content = formatStickyAddReply(sticky.body, await countCaptures(ctx.userId));
  } else {
    const [items, total] = await Promise.all([
      listCaptures(ctx.userId, 10),
      countCaptures(ctx.userId),
    ]);
    content = formatStickyListReply(items, total);
  }
  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content,
    meta: { source: "sticky-note" },
  });
};

/** "Idea: …" is kept in the person's own words, never sent to an agent (R30). */
const ideaTurn: TurnHandler = async (ctx) => {
  if (ctx.chatOnly || !saysIdea(ctx.text)) return null;
  const idea = await keepIdea({ userId: ctx.userId, words: ctx.text.trim(), source: "chat" });
  const project = ctx.projects.find((p) => p.entityProjectId === idea.projectId);
  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: `Kept as an idea${project && idea.projectId ? ` for ${projectTitle(project)}` : ""}, in your words. See it in [Ideas](/inbox/ideas).`,
    meta: { source: "idea" },
  });
};

const createProjectTurn: TurnHandler = async (ctx) => {
  const createReq = ctx.chatOnly ? null : parseCreateProjectRequest(ctx.text);
  if (!createReq) return null;

  let name = createReq.name;
  if (!name) {
    const titled =
      ctx.currentTitle !== "" && ctx.currentTitle !== DEFAULT_CONVERSATION_TITLE
        ? ctx.currentTitle
        : (deriveConversationTitle(ctx.text) ?? "");
    name = projectNameFromConversationTitle(titled);
  }
  if (!name) {
    return addMessage(ctx.conversationId, {
      role: "assistant",
      kind: "chat",
      content:
        "What should the new project be called? Say **create project my-app** or name this conversation first.",
      meta: { source: "create-project-needs-name" },
    });
  }

  const limitReply = await projectLimitReply(ctx);
  if (limitReply) return limitReply;

  let projectName = name;
  try {
    const created = await createUserProject({ userId: ctx.userId, name });
    projectName = created.name;
  } catch (e: unknown) {
    if (!isUniqueViolation(e)) throw e;
  }

  if (createReq.dispatchAfter) {
    return persistDispatch({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      existing: ctx.existing,
      projectKey: projectName,
      prompt: createReq.task
        ? `Build the first version of this new project: ${createReq.task}. Put it live and report the URL.`
        : "Continue from our discussion and implement the plan we agreed.",
      sourceText: ctx.text,
      intentId: createReq.task ? null : "next_best",
      attachmentSuffix: ctx.attachmentSuffix,
      agent: ctx.agent,
      model: ctx.model,
      attachments: ctx.attachments,
    });
  }

  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: `Registered **${projectName}**. It is now available from the Project control; say what you want to run.`,
    meta: { source: "create-project", projectKey: projectName },
  });
};

/** The plan's project cap, refused in the thread rather than as a 4xx nobody
 *  sees. The operator is exempt. */
async function projectLimitReply(ctx: TurnContext): Promise<ConversationMessage | null> {
  const user = await getUserById(ctx.userId);
  if (!user || isOperatorUser(user)) return null;
  const limit = getProjectLimit(user.plan);
  if (!Number.isFinite(limit)) return null;
  const current = await countActiveProjects(ctx.userId);
  if (current < limit) return null;
  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: `Project limit reached (${limit} on ${user.plan} plan). Upgrade to add more.`,
    meta: { source: "create-project-limit" },
  });
}

async function kickFleetReply(ctx: TurnContext, source: string): Promise<ConversationMessage> {
  const scopeKeys = ctx.selectedProjects.length > 0 ? ctx.selectedProjects : undefined;
  const outcome = await kickFleet(ctx.userId, {
    source: "loki",
    projectKeys: scopeKeys,
    requireFleetOn: false,
  });
  return addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: formatFleetKickReply(outcome),
    meta: {
      source,
      kicked: outcome.kicked,
      runnerConnected: outcome.runnerConnected,
    },
  });
}

const developAllFleetTurn: TurnHandler = async (ctx) => {
  if (ctx.chatOnly || !isDevelopAllFleetRequest(ctx.text)) return null;
  return kickFleetReply(ctx, "fleet-kick");
};

const moveForwardTurn: TurnHandler = async (ctx) => {
  if (ctx.chatOnly || !isMoveForwardRequest(ctx.text)) return null;
  if (ctx.selectedProjects.length === 1) {
    return persistDispatch({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      existing: ctx.existing,
      projectKey: ctx.selectedProjects[0],
      prompt: ctx.text,
      sourceText: ctx.text,
      intentId: "next_best",
      attachmentSuffix: ctx.attachmentSuffix,
      agent: ctx.agent,
      model: ctx.model,
      attachments: ctx.attachments,
    });
  }
  return kickFleetReply(ctx, "fleet-kick-move-forward");
};

const businessPlanTurn: TurnHandler = async (ctx) => {
  if (!isBusinessPlanRequest(ctx.text)) return null;
  const fleetProjectKey = resolveFleetCommandProjectKey(
    ctx.text,
    ctx.selectedProjects[0],
    ctx.projectNames,
  );
  const outcome = await runLokiBusinessPlan(ctx.userId, fleetProjectKey, ctx.projects);
  const assistant = await addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: outcome.ok ? formatBusinessPlanReply(outcome) : outcome.message,
    meta: {
      source: outcome.ok ? "business-plan" : `business-plan-${outcome.code}`,
      projectKey: outcome.ok ? outcome.projectKey : fleetProjectKey,
      entityId: outcome.ok ? outcome.entityId : null,
    },
  });
  if (outcome.ok) await linkProject(ctx, outcome.projectKey);
  return assistant;
};

const profileUpdateTurn: TurnHandler = async (ctx) => {
  const profileUpdate = parseProfileUpdateRequest(ctx.text);
  if (!profileUpdate) return null;
  const fleetProjectKey = resolveFleetCommandProjectKey(
    ctx.text,
    ctx.selectedProjects[0],
    ctx.projectNames,
  );
  const outcome = await proposeLokiProfileUpdate(
    ctx.userId,
    fleetProjectKey,
    ctx.projects,
    profileUpdate,
  );
  const assistant = await addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: outcome.ok ? formatProfileUpdateReply(outcome) : outcome.message,
    meta: {
      source: outcome.ok ? "profile-update-draft" : `profile-update-${outcome.code}`,
      projectKey: outcome.ok ? outcome.projectKey : fleetProjectKey,
      fieldKey: profileUpdate.fieldKey,
    },
  });
  if (outcome.ok) await linkProject(ctx, outcome.projectKey);
  return assistant;
};

const screenshotTurn: TurnHandler = async (ctx) => {
  const named = resolveFleetCommandProjectKey(ctx.text, ctx.selectedProjects[0], ctx.projectNames);
  // Nothing picked and nothing named: the screenshot itself may say which
  // project it is of. Without this, "fix this" + a screenshot from a chat
  // with no project fell through to an answer, and nothing got fixed.
  const shown =
    named || !ctx.hasImages ? null : projectShownInScreenshot(ctx.attachmentSuffix, ctx.projects);
  const screenshotProject = named ?? shown;
  if (!shouldDispatchScreenshot(ctx.text, ctx.hasImages, screenshotProject)) return null;
  return persistDispatch({
    projectNote: shown
      ? `I picked **${shown}** because that is what your screenshot shows. If it is a different project, pick it under Project and send again.`
      : undefined,
    userId: ctx.userId,
    conversationId: ctx.conversationId,
    existing: ctx.existing,
    projectKey: screenshotProject!,
    prompt: screenshotDispatchPrompt(ctx.text),
    sourceText: ctx.text,
    intentId: screenshotDispatchIntentId(ctx.text),
    attachmentSuffix: ctx.attachmentSuffix,
    agent: ctx.agent,
    model: ctx.model,
    attachments: ctx.attachments,
  });
};

/**
 * Deterministic fast paths, in order. Each is a complete answer or a pass.
 *
 * They run before the classifier because they are things the operator asked
 * for literally — a sticky note is not a dispatch, and "list my projects" is
 * not a question for a model. `chatOnly` (the proactive fleet-review starters)
 * skips the ones that would intercept an analysis request; the three below
 * that read the message rather than a phrasebook still apply.
 */
const FAST_PATHS: TurnHandler[] = [
  listProjectsTurn,
  stickyNoteTurn,
  ideaTurn,
  createProjectTurn,
  developAllFleetTurn,
  moveForwardTurn,
  businessPlanTurn,
  profileUpdateTurn,
  screenshotTurn,
];

async function dispatchResolvedCommand(
  ctx: TurnContext,
  resolution: CommandResolution,
  dispatchTargets: string[],
): Promise<ConversationMessage> {
  if (dispatchTargets.length === 1) {
    return persistDispatch({
      userId: ctx.userId,
      conversationId: ctx.conversationId,
      existing: ctx.existing,
      projectKey: dispatchTargets[0],
      prompt: resolution.prompt,
      sourceText: ctx.text,
      intentId: resolution.intentId,
      attachmentSuffix: ctx.attachmentSuffix,
      agent: ctx.agent,
      model: ctx.model,
      attachments: ctx.attachments,
    });
  }

  // "Next best" across several projects is the fleet kick, not N dispatches of
  // the same sentence — unless images are attached, which are per-project work.
  if (resolution.intentId === "next_best" && !ctx.hasImages) {
    const kick = await kickFleet(ctx.userId, {
      source: "loki",
      projectKeys: dispatchTargets,
      requireFleetOn: false,
    });
    const assistant = await addMessage(ctx.conversationId, {
      role: "assistant",
      kind: "chat",
      content: formatFleetKickReply(kick),
      meta: { source: "fleet-kick-multi", kicked: kick.kicked },
    });
    await linkProjects(
      ctx,
      kick.details.filter((d) => d.outcome === "kicked").map((d) => d.projectKey),
    );
    return assistant;
  }

  const attempts = await dispatchCommandToProjects({
    userId: ctx.userId,
    projectKeys: dispatchTargets,
    prompt: resolution.prompt,
    sourceText: ctx.text,
    intentId: resolution.intentId,
    attachmentSuffix: ctx.attachmentSuffix,
    agent: ctx.agent,
    model: ctx.model,
    attachments: ctx.attachments,
  });
  const assistant = await addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "dispatch",
    content: formatMultiDispatchReply(attempts, resolution.intentId ?? undefined),
    meta: {
      multiDispatch: true,
      projectKeys: dispatchTargets,
      attempts,
    },
  });
  await linkProjects(
    ctx,
    attempts.filter((a) => a.ok).map((a) => a.projectKey),
  );
  return assistant;
}

/**
 * The way to run a message on a project, carried under an ANSWER rather than
 * instead of one. This used to stop the turn and reply "Which project should I
 * run that on?" over a grid of every project — 17 buttons on a phone — so a
 * plain question ("let's keep improving this interface") got a form back
 * instead of a reply. Now Loki answers, and the offer sits under the answer,
 * closed, for the times you did mean "go do it".
 *
 * Says what we understood: a name that reads like a project we don't have is
 * named, so the person knows their sentence was read.
 */
function runOfferFor(ctx: TurnContext, resolution: CommandResolution): Record<string, unknown> {
  const unknown = unknownProjectMention(ctx.text, ctx.projectNames);
  return {
    runOffer: true,
    intentId: resolution.intentId,
    pendingText: ctx.text,
    projectOptions: ctx.projectNames,
    ...(unknown ? { unknownProject: unknown } : {}),
  };
}

async function chatReply(
  ctx: TurnContext,
  resolution: CommandResolution,
  emit: Emit,
  extraMeta: Record<string, unknown> = {},
): Promise<ConversationMessage> {
  const chatProject = resolveLokiChatProjectKey(
    resolution,
    ctx.selectedProjects,
    ctx.projectNames,
    ctx.text,
  );
  const chatPrompt = await buildLokiChatPrompt(
    ctx.userId,
    resolution.prompt + ctx.attachmentSuffix,
    chatProject,
    ctx.timeZone,
  );
  // Answer AND, in parallel, mine the raw user message for an actionable
  // request (message/email/event/commitment) → enqueue a draft the operator
  // approves. This is the queue's producer on the main chat surface; the
  // deterministic parsers above already handle create-project / profile-update,
  // so this only fires for the four external action types. Best-effort — a
  // failure just means nothing queued, never a broken reply.
  const compactedHistory = compactTurnHistory(
    ctx.existing.messages
      .filter((m) => m.role === "user" || m.role === "assistant")
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    ctx.model,
  );
  const [loki, queued] = await Promise.all([
    askLoki(chatPrompt, {
      // The operator is watching this one: stream the prose and name each
      // tool as it runs, rather than going silent for the whole turn.
      onEvent: emit,
      // Proactive fleet reviews are one-shot analyses — route them to the warm
      // shared ask-session (same as /api/loki) rather than a cold per-conversation
      // session, which on a modest model can echo the injected context instead of
      // answering. Normal chat keeps its own per-thread memory.
      sessionKey: ctx.chatOnly
        ? `agent:main:web:ask:${ctx.userId}`
        : `agent:main:web:conv:${ctx.conversationId}`,
      userId: ctx.userId,
      model: ctx.model,
      pool: ctx.pool,
      timeZone: ctx.timeZone,
      // This answer lands in a thread with reply buttons under it.
      replies: true,
      // The thread so far, compacted via @bitbaum/ai-kit/context so long
      // threads stay KV-cache friendly and small models keep signal over noise.
      history: compactedHistory.history,
    }),
    // A plain question asks for nothing to be done; looking for it anyway held
    // the finished answer back.
    isPlainQuestion(ctx.text)
      ? null
      : enqueueProposalFromMessage(ctx.userId, ctx.text, new Date().toISOString()).catch(
          () => null,
        ),
  ]);
  // The bold next-build line stays only when the person asked for direction;
  // otherwise it comes off the answer and is kept in meta, so a "yes" to an
  // answer about last week's spending does not send a build nobody asked for.
  const held = holdBuildLine(
    (typeof loki.body.text === "string" && loki.body.text) ||
      (typeof loki.body.error === "string" ? loki.body.error : "Loki is unavailable right now."),
    ctx.text,
  );
  const enriched = enrichLokiTurn({
    userMessage: ctx.text,
    assistantText: held.text,
    currentRoute: "/loki",
    modelName: typeof loki.body.model === "string" ? loki.body.model : ctx.model,
  });
  const reply = enriched.cleanedText;
  const assistant = await addMessage(ctx.conversationId, {
    role: "assistant",
    kind: "chat",
    content: reply,
    meta: {
      ...extraMeta,
      projectKey: chatProject,
      ...(held.buildLine ? { buildLine: held.buildLine } : {}),
      ...(enriched.screenSuggestions.length > 0
        ? { screenSuggestions: enriched.screenSuggestions }
        : {}),
      modelTier: enriched.modelTier,
      ...(enriched.offerEscalation ? { offerEscalation: true } : {}),
      // What the person is likely to say next, as one-tap buttons under the
      // latest answer. Kept apart from `content` so the stored answer — what
      // is copied, spoken, saved to memory and fed back as history — never
      // carries the block it came in.
      ...(readReplies(loki.body).length > 0 ? { replies: readReplies(loki.body) } : {}),
      // The person's own model failed this turn: the footer offers the free
      // chain for the same words, one tap, chosen by them (see AskLokiOpts.pool).
      ...(loki.body.fallbackFree === true ? { ownModelFailed: true, pendingText: ctx.text } : {}),
      // Provenance — which brain, which model, what was retrieved, which
      // tools ran, and whether the answer verified clean. Persisted whole:
      // this used to keep `model` and `sources` and drop `grounding`, so a
      // flagged answer reopened from history rendered as a clean one.
      ...pickProvenance(loki.body),
      // Persisted so a reopened thread can still resolve its citations. A
      // transcript that renders [F8] as a bare handle after reload would be
      // showing the operator a source they cannot reach.
      ...(Array.isArray(loki.body.sources) && loki.body.sources.length > 0
        ? { sources: loki.body.sources }
        : {}),
      ...(queued
        ? {
            queuedActionId: queued.id,
            queuedActionTitle: queued.title,
            queuedActionType: queued.type,
            // Whether it is waiting on the operator or already running —
            // the footer says different things, and saying the wrong one
            // sends them to approve something that needs no approval.
            queuedActionAutoApproved: queued.autoApproved,
          }
        : {}),
    },
  });
  if (chatProject) await linkProject(ctx, chatProject);
  return assistant;
}

/** The line the previous answer offered, when this turn is a bare "yes" to it. */
function agreedCommand(text: string, messages: ConversationMessage[]): string | null {
  if (!isBareConfirmation(text)) return null;
  const last = [...messages].reverse().find((m) => m.role === "assistant");
  return offeredCommand(last?.content);
}

/** The classifier path: dispatch, ask which project, or answer. */
async function resolveAndAnswer(ctx: TurnContext, emit: Emit): Promise<ConversationMessage> {
  // Said before the first reading, not after it: silence reads as a hang.
  emit({ type: "status", label: "reading-records" });
  const resolution: CommandResolution = ctx.chatOnly
    ? {
        kind: "chat",
        projectKey: ctx.selectedProjects[0] ?? null,
        intentId: null,
        prompt: ctx.text,
        needsProject: false,
        reason: "forced chat (proactive fleet review)",
      }
    : await resolveCommand(
        {
          text: ctx.text,
          projects: ctx.projectNames,
          selectedProject: ctx.selectedProjects[0],
        },
        ctx.userId,
      );

  const dispatchTargets = resolveDispatchTargets({
    resolution,
    selectedProjects: ctx.selectedProjects,
    namedInText: projectMentionedIn(ctx.text, ctx.projectNames),
  });

  if (resolution.kind === "command" && dispatchTargets.length > 0) {
    return dispatchResolvedCommand(ctx, resolution, dispatchTargets);
  }
  const offer = shouldAskForProject(resolution, ctx.projectNames)
    ? runOfferFor(ctx, resolution)
    : {};
  return chatReply(ctx, resolution, emit, offer);
}

/** Persist the human turn, and title an untitled thread from its first line. */
async function persistUserTurn(
  userId: string,
  conversationId: string,
  existing: { conversation: Conversation; messages: ConversationMessage[] },
  text: string,
  attachments: Attachment[] | undefined,
  displayText?: string,
) {
  // Pictures are kept with the thread and shown in the bubble; only text
  // files still need naming in the message itself.
  const images = (attachments ?? []).filter(
    (a): a is Extract<Attachment, { kind: "image" }> => a.kind === "image",
  );
  const ids = await saveConversationImages(userId, conversationId, images).catch(() => []);
  const kept = ids.map((id, i) => ({
    src: conversationImagePath(conversationId, id),
    caption: images[i].name,
  }));
  // A picture that could not be stored is still named, never silently lost.
  const unsaved = ids.length === images.length ? [] : images;
  const named = [...(attachments ?? []).filter((a) => a.kind !== "image"), ...unsaved];
  await addMessage(conversationId, {
    role: "user",
    content: text + attachmentNoteLabel(named),
    meta: {
      ...(kept.length > 0 ? { images: kept } : {}),
      ...(displayText ? { displayText } : {}),
    },
  });
  const titleForAuto = existing.conversation.title.trim();
  if (
    existing.messages.length === 0 &&
    (titleForAuto === "" || titleForAuto === DEFAULT_CONVERSATION_TITLE)
  ) {
    const title = deriveConversationTitle(displayText ?? text);
    if (title) await updateConversationTitle(userId, conversationId, title);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const idOrResp = await readIdParam(params);
  if (idOrResp instanceof NextResponse) return idOrResp;
  const conversationId = idOrResp;

  const dataOrResp = await readJsonBody(req, Body);
  if (dataOrResp instanceof NextResponse) return dataOrResp;
  const {
    text: rawText,
    displayText,
    selectedProjects,
    agent,
    model,
    attachments: rawAttachments,
    dispatchOnly,
    chatOnly,
  } = dataOrResp;
  const text = rawText.trim() || DEFAULT_VISION_QUESTION;
  const attachments = rawAttachments?.map(normalizeAttachment);
  const hasImages = (attachments ?? []).some((a) => a.kind === "image");

  // Read the thread BEFORE opening the stream. Everything that can still answer
  // with a plain status code belongs on this side of the boundary — a 404
  // delivered as an SSE frame is a 200 as far as every caller and probe is
  // concerned.
  const existing = await getConversationWithMessages(userId, conversationId);
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

  return sseResponse<LokiStreamEvent>(
    encodeLokiEvent,
    async (emit) => {
      /** The persisted turn, as it goes over the wire. */
      const send = (m: ConversationMessage) =>
        emit({
          type: "message",
          message: {
            ...m,
            createdAt: m.createdAt.toISOString(),
            meta: m.meta ?? null,
          } as WireMessage,
        });

      // Describing an attached screenshot is a model call of its own and can take
      // seconds — named here rather than spent in silence.
      if (hasImages) emit({ type: "status", label: "reading-images" });
      const attachmentSuffix = await buildAttachmentSuffix(attachments, text);

      if (!dispatchOnly) {
        await persistUserTurn(userId, conversationId, existing, text, attachments, displayText);
      }

      const projects = await getUserProjects(userId);
      const ctx: TurnContext = {
        userId,
        conversationId,
        existing,
        // "Yes, do it" under an answer that ended in a ready-to-send line runs
        // that line; the thread still shows what the person actually said.
        text: (!chatOnly && agreedCommand(text, existing.messages)) || text,
        currentTitle: existing.conversation.title.trim(),
        projects,
        projectNames: projects.map((p) => p.name),
        selectedProjects,
        agent: agent as AdapterId | undefined,
        model,
        attachments,
        attachmentSuffix,
        hasImages,
        chatOnly: Boolean(chatOnly),
        timeZone: dataOrResp.timeZone,
        ...(dataOrResp.pool ? { pool: dataOrResp.pool } : {}),
      };

      // The thread's first answer is when it can be named — from here, so it
      // does not depend on the page still being open three seconds later.
      const firstAnswer = !existing.messages.some((m) => m.role === "assistant");
      const finish = (m: ConversationMessage) => {
        send(m);
        if (firstAnswer) nameThreadSoon(userId, conversationId);
      };

      for (const fastPath of FAST_PATHS) {
        const answered = await fastPath(ctx);
        if (answered) return finish(answered);
      }

      return finish(await resolveAndAnswer(ctx, emit));
    },
    req.signal,
    (e) => ({
      type: "error",
      error: e instanceof Error ? e.message : "Loki could not finish this turn.",
    }),
  );
}
