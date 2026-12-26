/**
 * A handed-over PRD, acting (R5.2, R5.3, R5.8). With every pass of the PRD
 * watchdog, and once when the yes is given: read the plan as the page reads
 * it, tell running sessions that the PRD has a new version, start the next
 * item through the same door as the page's own Start, and tell the owner what
 * they have to know. handover-step.ts holds the rules.
 */
import { claimHandover, handoverStands, updateHandover } from "@/db/queries/prd-handovers";
import { mergeRunPayload, listOpenRuns } from "@/db/queries/orchestration-runs";
import { enqueueInjectCommand } from "@/db/queries/pending-commands";
import { getUserProjectByEntityId } from "@/db/queries/user-projects";
import type { PrdHandoverRow, UserProject } from "@/db/schema";
import { APP_URL } from "@/config/brand";
import { injectPrompt } from "@/lib/inject-core";
import { notifyPerson } from "@/lib/notify/person";
import { ORCHESTRATION_ADAPTER_IDS } from "@/lib/orchestration/contract";
import { newVersionNote } from "@/lib/prd/controls";
import type { PrdPageData } from "@/lib/prd/page-data";
import { itemBrief } from "@/lib/prd/item-brief";
import { loadProjectPrd } from "@/lib/prd/project-load";
import { ASKED_OWNER, PAUSED_BY_OWNER } from "@/lib/prd/sessions";
import { prdItemPrompt, prdItemSessionTitle } from "@/lib/prd/start";
import { prdBuildClosing } from "@/lib/project-dispatch-prompt";
import { handoverStep, type HandoverNotice } from "./handover-step";

type Adapter = (typeof ORCHESTRATION_ADAPTER_IDS)[number];

export type HandoverLook = { slug: string; started: string | null; text: string };

/** One look at one hand-over. Null: another look is under way, or it was taken back. */
export async function lookAtHandover(id: string, now = new Date()): Promise<HandoverLook | null> {
  const row = await claimHandover(id, now);
  if (!row) return null;
  const project = await getUserProjectByEntityId(row.userId, row.projectId);
  const say = async (text: string) => {
    await updateHandover(row.id, { nowText: text });
    return { slug: row.slug, started: null, text };
  };
  if (!project) return say("The project is not on your list any more, so nothing starts.");
  const prd = await loadProjectPrd({
    viewerId: row.userId,
    ownerId: row.userId,
    project: { id: row.projectId, name: project.name },
    userProject: project,
    gitUrl: project.gitUrl,
    slug: row.slug,
  });
  if (prd.state !== "ready")
    return say(
      "The PRD could not be read just now, so nothing starts. Loki looks again by itself.",
    );
  const { data } = prd;
  await tellNewVersion(row, data);

  const step = handoverStep(data, row);
  let { text } = step;
  let started: string | null = null;
  let attempts = row.attempts;
  let notices = step.tell;
  if (step.start && (await handoverStands(row.id))) {
    const result = await startItem(row, project, data, step.start.id);
    if (result.ok) {
      started = step.start.id;
      attempts = { ...attempts, [started]: (attempts[started] ?? 0) + 1 };
      text = `${started} was started. The next item starts after it.`;
    } else {
      text = `${step.start.id} could not be started: ${result.why} Loki tries again by itself.`;
      notices = [...notices, { key: `refused:${step.start.id}`, text }];
    }
  }
  if (step.done) notices = [...notices, { key: "done", text }];
  // Written before the messages go out: a message that fails is not repeated
  // every five minutes, and the page says the same.
  const fresh = notices.filter((n) => !row.told.includes(n.key));
  await updateHandover(row.id, {
    attempts,
    nowText: text,
    told: [...row.told, ...fresh.map((n) => n.key)].slice(-200),
    ...(step.done ? { doneAt: now } : {}),
  });
  for (const notice of fresh) await tell(row, data, notice);
  return { slug: row.slug, started, text };
}

async function startItem(
  row: PrdHandoverRow,
  project: UserProject,
  data: PrdPageData,
  itemId: string,
): Promise<{ ok: true } | { ok: false; why: string }> {
  const item = data.phases.flatMap((p) => p.items).find((i) => i.id === itemId)!;
  const adapter = (ORCHESTRATION_ADAPTER_IDS as readonly string[]).includes(row.tool?.agent ?? "")
    ? (row.tool!.agent as Adapter)
    : undefined;
  const prompt = prdItemPrompt({
    slug: data.slug,
    version: data.version,
    versionWhen: data.versionWhen,
    item,
    walkSet: data.walkSet ?? data.statusLists[0]?.set ?? null,
    keptPrivate: data.private,
    brief: itemBrief(item, data.private, data.slug),
  });
  try {
    const { status, body } = await injectPrompt(
      {
        tab: project.name,
        projectId: row.projectId,
        customPrompt: `${prompt}\n\n${prdBuildClosing()}`,
        title: prdItemSessionTitle(item),
        adapter,
        builderChannel: row.tool?.channel,
        model: row.tool?.model ?? undefined,
        session: "fresh",
        freshPrd: {
          slug: data.slug,
          tab: project.name,
          item: item.id,
          step: null,
          prdVersion: data.version,
        },
        allowHostedFallback: false,
      },
      row.userId,
    );
    if (status < 400) return { ok: true };
    const why = typeof body.error === "string" ? body.error.trim() : "the machine refused it";
    return { ok: false, why: /[.!?]$/.test(why) ? why : `${why}.` };
  } catch (e) {
    console.error(`[prd-handover] ${data.slug} ${itemId}:`, e);
    return { ok: false, why: "something went wrong on Loki's side." };
  }
}

/**
 * A session that builds from an older text is told once what changed since
 * (R5.8). It is never restarted; a paused one is told when it goes on.
 */
async function tellNewVersion(row: PrdHandoverRow, data: PrdPageData): Promise<void> {
  if (!data.version) return;
  const behind = data.phases
    .flatMap((p) => p.items)
    .flatMap((i) => (i.session ? [i.session] : []))
    .filter(
      (s) =>
        s.runId &&
        s.version &&
        s.version !== data.version &&
        !s.disconnected &&
        s.heldReason !== PAUSED_BY_OWNER &&
        // Typed now, the note would be taken as the answer to its question.
        s.heldReason !== ASKED_OWNER,
    );
  if (behind.length === 0) return;
  const runs = await listOpenRuns(0);
  for (const session of behind) {
    const run = runs.find((r) => r.id === session.runId && r.userId === row.userId);
    const mark = run?.payload?.prdBuild;
    if (mark?.askedAt) continue;
    if (!run || mark?.slug !== data.slug || mark.prdVersion === data.version) continue;
    try {
      await enqueueInjectCommand(row.userId, {
        tab: session.tab,
        ...(session.channel ? { channel: session.channel } : {}),
        prompt: newVersionNote({
          slug: data.slug,
          from: session.version!,
          to: data.version,
          changes: data.changes,
        }),
        promptKey: "",
        promptLabel: `PRD ${data.version}`,
        adapter: run.adapter as Adapter,
      });
      await mergeRunPayload(run.id, { prdBuild: { ...mark, prdVersion: data.version } });
    } catch (e) {
      console.error(`[prd-handover] note to ${session.tab}:`, e);
    }
  }
}

async function tell(row: PrdHandoverRow, data: PrdPageData, notice: HandoverNotice): Promise<void> {
  const url = `${APP_URL}/projects/${row.projectId}?prd=${encodeURIComponent(row.slug)}#prd`;
  await notifyPerson(row.userId, {
    source: "prd-build",
    category: "results",
    text: `${data.title ?? row.slug}\n${notice.text}`,
    buttons: [[{ text: "Open the PRD", url }]],
    key: `prd:${row.id}:${notice.key}`,
  }).catch((e) => console.error(`[prd-handover] notice ${notice.key}:`, e));
}

/** Every open hand-over, one after another; one that fails does not stop the others. */
export async function runHandovers(): Promise<{ started: string[]; failed: string[] }> {
  const { listOpenHandovers } = await import("@/db/queries/prd-handovers");
  const out = { started: [] as string[], failed: [] as string[] };
  for (const row of await listOpenHandovers()) {
    try {
      const look = await lookAtHandover(row.id);
      if (look?.started) out.started.push(`${row.slug} ${look.started}`);
    } catch (e) {
      console.error(`[prd-handover] ${row.slug}:`, e);
      out.failed.push(row.slug);
    }
  }
  return out;
}
