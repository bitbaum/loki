/**
 * Keeping a project's page on OrangeCat linked and current.
 *
 * Three acts, all the owner's:
 *
 *   LINK    a page that already exists over there (made by hand, or by another
 *           tool) to a project here. Loki opens the page without a key, so it
 *           is known to exist and to be public, and compares the actor it
 *           belongs to with the one this account signs in to OrangeCat as.
 *           Stored exactly where a published page is stored, so the public map
 *           and every other reader see it with no second code path.
 *   LOOK    whenever the project is opened, the fleet page is opened or the
 *           Story is saved: hold OrangeCat's words against Loki's. A difference
 *           becomes ONE waiting approval per project, rewritten in place while
 *           it waits, withdrawn when the two sides agree again. There is no
 *           timer: a look is always somebody opening or saving something.
 *   DECIDE  the owner sends the fields they tick, or keeps OrangeCat's words.
 *           Either way it is remembered in the queue itself, so a field they
 *           chose to keep is not asked about again until Loki's own words for
 *           it change.
 *
 * Nothing is sent from here. A yes goes through the same queue and the same
 * executor as every other thing Loki does in a person's name
 * (lib/actions/decide-action → orangecat-profile-send.ts).
 */

import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema";
import type { UserProject } from "@/db/schema/user-projects";
import {
  expireDraft,
  getActionById,
  getActionsOfKindForProject,
  updateDraftProposal,
  type ActionRow,
} from "@/db/queries/actions";
import {
  getOrangeCatLinksForProject,
  linkOrangeCatEntity,
  unlinkOrangeCatEntity,
} from "@/db/queries/orangecat-links";
import { getUserProjects } from "@/db/queries/user-projects";
import { ORANGECAT_PUBLIC_ORIGIN, orangeCatProjectUrl } from "@/config/orangecat";
import { decideAction } from "@/lib/actions/decide-action";
import { isDraftDecidable } from "@/lib/actions/decidable";
import { enqueueAction } from "@/lib/actions/enqueue-action";
import { ACTION_STATUS, ACTION_TYPE } from "@/lib/constants/statuses";
import { getOrangeCatSubject } from "./orangecat-identity";
import {
  PROFILE_FIELDS,
  PAGE_UPDATE_KIND,
  keptMarksFrom,
  narrowToAccepted,
  orangeCatProjectIdFrom,
  parsePageUpdatePayload,
  profileDifferences,
  profileOwnership,
  pageUpdatePayload,
  pageUpdateReason,
  pageUpdateTitle,
  sameProposal,
  type OrangeCatProfileState,
  type ProfileDifference,
  type ProfileField,
  type ProfileSide,
} from "./orangecat-profile";
import { readOrangeCatProfile } from "./orangecat-profile-read";
import { findOwnProject, lokiProfileSideFor } from "./orangecat-profile-source";

/**
 * One waiting approval per project, saying what differs now.
 *
 * `mayAsk` is false when nothing could be sent anyway (the page belongs to
 * somebody else): a question the owner cannot answer with yes is not put to
 * them, and one that was already waiting is withdrawn.
 */
async function settleQueue(
  userId: string,
  project: UserProject,
  orangecatProjectId: string,
  sides: { loki: ProfileSide; orangecat: ProfileSide } | null,
  mayAsk: boolean,
): Promise<{ differences: ProfileDifference[]; actionId: string | null }> {
  const rows = await getActionsOfKindForProject(userId, PAGE_UPDATE_KIND, project.id);
  const now = new Date();
  let waiting: ActionRow | null = null;
  for (const row of rows) {
    if (row.status !== ACTION_STATUS.DRAFT) continue;
    const about = parsePageUpdatePayload(row.payload)?.orangecatProjectId;
    // A draft about another page (relinked since), a second one, or one too old
    // to decide is no longer a question. It also holds the title, and a new
    // one could not be queued beside it.
    if (!waiting && about === orangecatProjectId && isDraftDecidable(row, now)) waiting = row;
    else await expireDraft(row.id);
  }

  // The page could not be read this time: what waits is left as it is.
  if (!sides) return { differences: [], actionId: waiting?.id ?? null };

  const differences = mayAsk
    ? profileDifferences(sides.loki, sides.orangecat, keptMarksFrom(rows))
    : [];
  if (differences.length === 0) {
    if (waiting) await expireDraft(waiting.id);
    return { differences, actionId: null };
  }

  const payload = pageUpdatePayload(project.id, orangecatProjectId, differences);
  const reasoning = pageUpdateReason(differences);
  if (waiting) {
    const held = parsePageUpdatePayload(waiting.payload);
    if (!held || !sameProposal(held, differences)) {
      await updateDraftProposal(waiting.id, userId, {
        payload: { ...payload, origin: "loki" },
        reasoning,
      });
    }
    return { differences, actionId: waiting.id };
  }

  const outcome = await enqueueAction(
    userId,
    {
      type: ACTION_TYPE.OTHER,
      title: pageUpdateTitle(project.name),
      payload,
      reasoning,
      entityId: project.entityProjectId,
    },
    // Loki noticed this itself: it waits for a yes, whatever standing rules exist.
    { origin: "loki" },
  );
  if (outcome.action) return { differences, actionId: outcome.action.id };
  // Two looks at once (the project page and the fleet page): the other one
  // queued it a moment ago, and the title can wait only once. Take theirs.
  const theirs = (await getActionsOfKindForProject(userId, PAGE_UPDATE_KIND, project.id)).find(
    (row) => row.status === ACTION_STATUS.DRAFT,
  );
  return { differences, actionId: theirs?.id ?? null };
}

async function stateOf(userId: string, project: UserProject): Promise<OrangeCatProfileState> {
  const subject = await getOrangeCatSubject(userId);
  const connected = Boolean(subject);
  const orangecatProjectId = project.orangecatProjectId?.toLowerCase();
  if (!orangecatProjectId) return { linked: false, connected };

  const links = await getOrangeCatLinksForProject(userId, project.id).catch(() => null);
  const link = links?.find(
    (l) => l.entityType === "project" && l.entityId.toLowerCase() === orangecatProjectId,
  );
  const base = {
    linked: true as const,
    connected,
    orangecatProjectId,
    url: orangeCatProjectUrl(orangecatProjectId),
    by: link?.role === "public_profile" ? ("hand" as const) : ("publish" as const),
  };

  const read = await readOrangeCatProfile(orangecatProjectId);
  if (!read.found) {
    // Gone: nothing can be sent, so what waited is withdrawn. Unreachable: it
    // is left as it is, and the next look decides.
    const queued = await settleQueue(userId, project, orangecatProjectId, null, false);
    if (read.why === "gone" && queued.actionId) await expireDraft(queued.actionId);
    return {
      ...base,
      page: read.why,
      title: link?.title ?? null,
      ownership: "unknown",
      differences: [],
      actionId: null,
    };
  }

  const ownership = profileOwnership(read.profile, subject);
  const sides = { loki: await lokiProfileSideFor(project), orangecat: read.profile.side };
  // A question the owner cannot answer with yes is not put to them: somebody
  // else's page, or no OrangeCat account to send as.
  const mayAsk = ownership !== "other" && connected;
  const queued = await settleQueue(userId, project, orangecatProjectId, sides, mayAsk);
  return {
    ...base,
    page: "ok",
    title: read.profile.title,
    ownership,
    differences: queued.differences,
    actionId: queued.actionId,
  };
}

/**
 * Where a project's OrangeCat page stands against the project. Looking counts:
 * a difference is put to the owner as one waiting approval, and one that no
 * longer holds is withdrawn. Nothing is sent. Null when the project is not
 * this person's.
 */
export async function checkOrangeCatProfile(
  userId: string,
  ref: string,
): Promise<OrangeCatProfileState | null> {
  const project = await findOwnProject(userId, ref);
  return project ? stateOf(userId, project) : null;
}

/**
 * The look after something was saved: for `after()` in the route that saved
 * it, so it never fails or slows the save it follows.
 */
export async function lookAfterSave(userId: string, ref: string): Promise<void> {
  try {
    await checkOrangeCatProfile(userId, ref);
  } catch (err) {
    console.warn("[orangecat-profile] look after save failed", { ref, err });
  }
}

const LOOK_AGAIN_MS = 10 * 60 * 1000;
const lastLook = new Map<string, number>();

/**
 * Look at every OrangeCat page this person's projects are linked to. For a
 * page that lists many projects at once (the fleet): each project is looked at
 * no more than once in ten minutes from here, one after the other.
 */
export async function checkOwnLinkedProfiles(userId: string, now = Date.now()): Promise<void> {
  const mine = await getUserProjects(userId).catch((): UserProject[] => []);
  const linked = mine.filter((p) => p.orangecatProjectId);
  for (const project of linked.slice(0, 25)) {
    const seen = lastLook.get(project.id);
    if (seen !== undefined && now - seen < LOOK_AGAIN_MS) continue;
    lastLook.set(project.id, now);
    await stateOf(userId, project).catch((err: unknown) => {
      console.warn("[orangecat-profile] look failed", { projectId: project.id, err });
    });
  }
}

export type ProfileLinkResult =
  | { ok: true; state: OrangeCatProfileState }
  | {
      ok: false;
      status: number;
      reason: "bad_address" | "not_found" | "already" | "not_connected" | "gone" | "other" | "busy";
      error: string;
    };

/**
 * Link a page that already exists on OrangeCat to a project here.
 *
 * Refused unless the account signs in to OrangeCat, because that is the only
 * way to tell whose a page is: without it anyone could point their project at
 * any public page, and OrangeCat's own page would then name their project as
 * the one building it (api/orangecat/project-link).
 */
export async function linkOrangeCatProfile(
  userId: string,
  ref: string,
  pasted: string,
): Promise<ProfileLinkResult> {
  const orangecatProjectId = orangeCatProjectIdFrom(pasted);
  if (!orangecatProjectId) {
    return {
      ok: false,
      status: 400,
      reason: "bad_address",
      error: `That is not the address of a project on OrangeCat. It looks like ${ORANGECAT_PUBLIC_ORIGIN}/projects/… .`,
    };
  }
  const project = await findOwnProject(userId, ref);
  if (!project) return { ok: false, status: 404, reason: "not_found", error: "Project not found." };
  if (project.orangecatProjectId) {
    return {
      ok: false,
      status: 409,
      reason: "already",
      error: "This project already has a page on OrangeCat. Unlink it first.",
    };
  }
  const subject = await getOrangeCatSubject(userId);
  if (!subject) {
    return {
      ok: false,
      status: 409,
      reason: "not_connected",
      error: "Connect your OrangeCat account first, so Loki can check the page is yours.",
    };
  }

  const read = await readOrangeCatProfile(orangecatProjectId, { fresh: true });
  if (!read.found) {
    return read.why === "gone"
      ? {
          ok: false,
          status: 404,
          reason: "gone",
          error:
            "OrangeCat has no public page at that address. A draft is not public yet: publish it there first.",
        }
      : {
          ok: false,
          status: 502,
          reason: "busy",
          error: "OrangeCat did not answer. Try again shortly.",
        };
  }
  if (profileOwnership(read.profile, subject) === "other") {
    return {
      ok: false,
      status: 403,
      reason: "other",
      error:
        "That page belongs to another OrangeCat account than the one you are connected with. Loki links only a page of your own.",
    };
  }

  const [twin] = await db
    .select({ name: userProjects.name })
    .from(userProjects)
    .where(
      and(
        eq(userProjects.userId, userId),
        eq(userProjects.orangecatProjectId, orangecatProjectId),
        ne(userProjects.id, project.id),
      ),
    )
    .limit(1);
  if (twin) {
    return {
      ok: false,
      status: 409,
      reason: "already",
      error: `That page is already linked to your project ${twin.name}. Unlink it there first.`,
    };
  }

  // The same two places a published page is written to (orangecat-publish.ts),
  // so the map, the dossier and OrangeCat's "built in Loki" answer all read it.
  // `orangecatAutopost` is left alone: linking a page is no yes to posting on it.
  await db
    .update(userProjects)
    .set({ orangecatProjectId, updatedAt: new Date() })
    .where(and(eq(userProjects.id, project.id), eq(userProjects.userId, userId)));
  await linkOrangeCatEntity({
    userId,
    projectId: project.id,
    entityType: "project",
    entityId: orangecatProjectId,
    role: "public_profile",
    publicUrl: orangeCatProjectUrl(orangecatProjectId),
    title: read.profile.title ?? project.name,
  });

  return {
    ok: true,
    state: await stateOf(userId, { ...project, orangecatProjectId }),
  };
}

/**
 * Forget the link. The page on OrangeCat is not touched: taking a page down
 * is another act (unpublishProjectFromOrangeCat), and one a person who only
 * linked a page of theirs never asked Loki for.
 */
export async function unlinkOrangeCatProfile(
  userId: string,
  ref: string,
): Promise<{ ok: true; wasLinked: boolean } | { ok: false }> {
  const project = await findOwnProject(userId, ref);
  if (!project) return { ok: false };
  if (!project.orangecatProjectId) return { ok: true, wasLinked: false };
  await db
    .update(userProjects)
    .set({ orangecatProjectId: null, orangecatAutopost: null, updatedAt: new Date() })
    .where(and(eq(userProjects.id, project.id), eq(userProjects.userId, userId)));
  await unlinkOrangeCatEntity({ userId, projectId: project.id, entityType: "project" });
  const waiting = await getActionsOfKindForProject(userId, PAGE_UPDATE_KIND, project.id);
  for (const row of waiting) {
    if (row.status === ACTION_STATUS.DRAFT) await expireDraft(row.id);
  }
  return { ok: true, wasLinked: true };
}

export type ProfileDecision =
  | { ok: true; sent: ProfileField[]; kept: ProfileField[] }
  | { ok: false; status: number; error: string };

/**
 * The owner's answer to a waiting difference: send the fields they ticked,
 * keep the rest as OrangeCat has them. No field ticked keeps them all.
 */
export async function decideOrangeCatProfileUpdate(
  userId: string,
  ref: string,
  actionId: string,
  accepted: readonly ProfileField[],
): Promise<ProfileDecision> {
  const project = await findOwnProject(userId, ref);
  const action = project ? await getActionById(userId, actionId) : null;
  const payload = action ? parsePageUpdatePayload(action.payload) : null;
  if (
    !project ||
    !action ||
    !payload ||
    payload.projectId !== project.id ||
    action.status !== ACTION_STATUS.DRAFT
  ) {
    return {
      ok: false,
      status: 409,
      error: "This was already decided, or the page changed. Look again.",
    };
  }

  const asked = PROFILE_FIELDS.filter((field) => payload.fields[field]);
  const send = asked.filter((field) => accepted.includes(field));
  const kept = asked.filter((field) => !send.includes(field));

  if (send.length === 0) {
    const outcome = await decideAction(userId, actionId, "reject");
    return outcome.found
      ? { ok: true, sent: [], kept }
      : { ok: false, status: 409, error: "This was already decided. Look again." };
  }

  if (kept.length > 0) {
    const narrowed = await updateDraftProposal(actionId, userId, {
      payload: { ...narrowToAccepted(payload, send), origin: "loki" },
      reasoning: action.reasoning,
    });
    if (!narrowed) {
      return { ok: false, status: 409, error: "This was already decided. Look again." };
    }
  }

  const outcome = await decideAction(userId, actionId, "approve");
  if (!outcome.found) {
    return { ok: false, status: 409, error: "This was already decided. Look again." };
  }
  if (outcome.result?.executed) return { ok: true, sent: send, kept };
  return {
    ok: false,
    status: 502,
    error: outcome.result?.error ?? "OrangeCat did not take the change. Nothing was sent.",
  };
}
