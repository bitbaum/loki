import { notifyPerson } from "@/lib/notify/person";
import { logDebug } from "@/db/queries/debug-logs";
import { refreshOrInsertActiveAlert } from "@/db/queries/alerts";
import { pushToUser } from "@/lib/push-fanout";
import { PUSH_TAG_PREFIX } from "@/config/brand-storage";
import { APP_URL } from "@/config/brand";
import {
  createCodeRequestToken,
  sendCodePath,
  type CodeRequest,
} from "@/lib/previews/code-request";

/** Alert type — must match config/alert-types.ts. */
const ALERT_TYPE = "site_code_request";

/**
 * Someone at a private site's gate asked for the code. The owner hears it
 * where they hear everything (phone push, Telegram, the bell) with ONE
 * button, Send the code, which mails the code to the address that asked
 * (app/(app)/projects/[id]/send-code). Same contract as the other notifiers:
 * every channel, fire-and-forget, never throws; a log line when none reached.
 */
export async function notifyCodeRequest(input: {
  projectId: string;
  ownerId: string;
  name: string;
  request: CodeRequest;
}): Promise<void> {
  const { projectId, ownerId, name, request } = input;
  try {
    const path = sendCodePath(
      createCodeRequestToken({ projectId, email: request.email }),
      projectId,
    );
    const who = request.name ? `${request.name} (${request.email})` : request.email;
    const headline = `${who} asks for the code to ${name}`;
    const key = `site-code:${projectId}:${request.email}`;
    const [pushResult, telegram] = await Promise.all([
      pushToUser(ownerId, {
        title: `Code for ${name}?`,
        body: `${who} asks for it. Tap to send it.`,
        url: path,
        tag: `${PUSH_TAG_PREFIX}${key}`,
      }),
      notifyPerson(ownerId, {
        source: "site-code",
        category: "decisions",
        text: `🔑 ${headline}`,
        buttons: [[{ text: "Send the code", url: `${APP_URL}${path}` }]],
        key,
      }).catch(() => ({ ok: false as const })),
      refreshOrInsertActiveAlert({
        userId: ownerId,
        type: ALERT_TYPE,
        severity: "info",
        title: headline,
        description: "One tap sends them the link that opens it, and the code.",
        actionUrl: path,
      }),
    ]);
    if (pushResult.sent === 0 && !telegram.ok) {
      void logDebug({
        source: "previews/code-request",
        level: "warn",
        message: `code request for ${projectId} reached no push or Telegram (push: ${pushResult.reason ?? "none"}); the bell has it`,
      });
    }
  } catch (e) {
    void logDebug({
      source: "previews/code-request",
      level: "warn",
      message: `code request notify failed for ${projectId}: ${(e as Error).message}`,
    });
  }
}
