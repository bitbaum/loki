/**
 * Invite links carry a bearer token in the path (/invite/<token>,
 * /api/invitations/<token>, and the project and machine twins). Anything that
 * records a URL — the error log in debug_logs, Sentry events — keeps only the
 * first four characters (Skif DLE-24 S8): enough to tell two links apart in a
 * log, never enough to open one. Pure, no imports: the edge and browser
 * Sentry configs load it too.
 */
const INVITE_TOKEN_IN_PATH =
  /(\/(?:invite|api\/invitations)(?:\/(?:project|machine))?\/)([A-Za-z0-9_-]{20,})/g;

export function redactInviteTokens(text: string): string {
  return text.replace(INVITE_TOKEN_IN_PATH, (_m, prefix: string, token: string) => {
    return `${prefix}${token.slice(0, 4)}[redacted]`;
  });
}

/** A Sentry event (or any JSON value) with every invite token redacted. */
export function redactInviteTokensDeep<T>(value: T): T {
  try {
    const json = JSON.stringify(value);
    // "/invit" covers both /invite/ and /api/invitations/.
    if (json === undefined || !json.includes("/invit")) return value;
    return JSON.parse(redactInviteTokens(json)) as T;
  } catch {
    return value;
  }
}
