/**
 * Sending an approved change to a project's page on OrangeCat.
 *
 * Reached only from the action queue's executor (lib/actions/execute-action),
 * so only after the owner's yes: on the project page, on the Approvals page,
 * or through any other door that queue has. It sends exactly the fields that
 * approval names and exactly the words it shows.
 *
 * Three refusals, each one a case where sending would not be what was agreed:
 *
 *   1. The project no longer points at that page (unlinked or repointed since).
 *   2. The page changed over there since the owner looked. They agreed to
 *      replace the words they were SHOWN; replacing newer ones unseen is a
 *      different act, so it stops and the next look asks again.
 *   3. OrangeCat says no. Its own rules decide whose page it is and which
 *      fields may be written (money and visibility never: its
 *      src/domain/projects/content-fields.ts), and Loki does not argue.
 *
 * It acts as the person, with their own token from "Login with OrangeCat",
 * never with the studio's service key.
 */

import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { userProjects } from "@/db/schema";
import { ORANGECAT_API_ORIGIN } from "@/config/orangecat";
import { getOrangeCatLink } from "./orangecat-identity";
import {
  PROFILE_FIELDS,
  PROFILE_FIELD_LABEL,
  patchBodyOf,
  sameFieldValue,
  type PageUpdatePayload,
} from "./orangecat-profile";
import { readOrangeCatProfile, rememberOrangeCatProfile } from "./orangecat-profile-read";

export type ProfileSendResult = { ok: true } | { ok: false; error: string };

const refused = (error: string): ProfileSendResult => ({ ok: false, error });

export async function sendOrangeCatProfileUpdate(
  userId: string,
  payload: PageUpdatePayload,
): Promise<ProfileSendResult> {
  const body = patchBodyOf(payload);
  if (Object.keys(body).length === 0) return refused("There was nothing to send.");

  const project = await db.query.userProjects.findFirst({
    where: and(eq(userProjects.id, payload.projectId), eq(userProjects.userId, userId)),
    columns: { orangecatProjectId: true },
  });
  if (project?.orangecatProjectId?.toLowerCase() !== payload.orangecatProjectId) {
    return refused("The project is no longer linked to that OrangeCat page.");
  }

  const link = await getOrangeCatLink(userId);
  if (!link) {
    return refused(
      "Your OrangeCat account needs connecting again (Settings, sign in with OrangeCat). Nothing was sent.",
    );
  }

  const now = await readOrangeCatProfile(payload.orangecatProjectId, { fresh: true });
  if (!now.found) {
    return refused(
      now.why === "gone"
        ? "OrangeCat has no public page at that address any more. Nothing was sent."
        : "OrangeCat did not answer. Nothing was sent; try again shortly.",
    );
  }
  const moved = PROFILE_FIELDS.filter((field) => {
    const asked = payload.fields[field];
    return !!asked && !sameFieldValue(field, now.profile.side[field], asked.old);
  });
  if (moved.length > 0) {
    const names = moved.map((field) => PROFILE_FIELD_LABEL[field]).join(", ");
    return refused(
      `The OrangeCat page changed since you looked (${names}). Nothing was sent; look again.`,
    );
  }

  try {
    const res = await fetch(
      `${ORANGECAT_API_ORIGIN}/api/v1/projects/${payload.orangecatProjectId}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${link.accessToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      },
    );
    if (res.ok) {
      rememberOrangeCatProfile({ ...now.profile, side: { ...now.profile.side, ...body } });
      return { ok: true };
    }
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    console.warn("[orangecat-profile] update refused", {
      projectId: payload.projectId,
      status: res.status,
      detail,
    });
    // OrangeCat answers 403 both for "not your page" and for a connection that
    // may not write projects. Its own words tell the two apart.
    if (res.status === 401 || (res.status === 403 && /scope/i.test(detail))) {
      return refused(
        "OrangeCat did not accept the connection for changing projects. Sign in with OrangeCat again in Settings. Nothing was sent.",
      );
    }
    if (res.status === 403) {
      return refused(
        "OrangeCat says this page does not belong to the account you are connected with. Nothing was sent.",
      );
    }
    return refused(`OrangeCat did not take the change (answer ${res.status}). Nothing was sent.`);
  } catch (err) {
    console.warn("[orangecat-profile] update errored", { projectId: payload.projectId, err });
    return refused("OrangeCat did not answer. Nothing was sent; try again shortly.");
  }
}
