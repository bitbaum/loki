/**
 * GitHub refusing the token a coding session pushes with.
 *
 * When the server's token (GITHUB_ORG_TOKEN) or the person's token handed out
 * by /api/control/workspace-source is revoked, every clone, fetch and push of
 * a lane fails with git's "remote: Invalid username or token" and the run's
 * failure text was that raw git error (2026-12-13). The run now says what it
 * means, and the server raises one alert for it (alerts/push-token-refused).
 * Pure: the runner and the server both load it.
 */

/** The words a run's failure text carries when GitHub refused the token. */
export const PUSH_TOKEN_REFUSED = "GitHub refused the push token";

/** git / gh output that means the credential itself was refused (401), not a permission (403). */
const REFUSED =
  /Invalid username or (?:token|password)|Authentication failed for|requested URL returned error: 401|\bHTTP 401\b|Bad credentials/i;

export function isTokenRefusal(text: string | null | undefined): boolean {
  return typeof text === "string" && REFUSED.test(text);
}

/** The failure text for a refused token: what was being done, and what it stops. */
export function tokenRefusedText(doing: string): string {
  return `${PUSH_TOKEN_REFUSED} while ${doing}: sessions cannot push until it is replaced.`;
}

/** Does a stored failure text say the push token was refused? */
export function saysTokenRefused(text: string | null | undefined): boolean {
  return typeof text === "string" && text.includes(PUSH_TOKEN_REFUSED);
}
