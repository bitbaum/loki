import { BUILD_REQUESTS } from "@/config/build-requests";
import { getUserById } from "@/db/queries/users";
import type { BuildRequest } from "@/db/schema/build-requests";
import { appUrl, buildRequestTemplate, sendEmailFire } from "@/lib/email";

/** Mail the visitor where their request stands, at their account's address. */
export async function tellBuildRequest(row: BuildRequest): Promise<void> {
  const user = await getUserById(row.userId).catch(() => null);
  const to = user?.email?.trim();
  if (!to || row.status === "waiting") return;
  const mail = buildRequestTemplate({
    status: row.status,
    website: row.website,
    pageUrl: `${appUrl()}${BUILD_REQUESTS.pagePath(row.id)}`,
    previewUrl: row.previewUrl,
    accessCode: row.accessCode,
    note: row.note,
  });
  sendEmailFire(to, mail.subject, mail.html, mail.text);
}
