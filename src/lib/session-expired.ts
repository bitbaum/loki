/**
 * When a request says the person is no longer signed in (redesign PRD 6.1.1
 * "Found live" item 4): which answers are worth asking the session about,
 * and where signing in again leads. Pure; the prompt that uses it is
 * components/shell/SessionExpiredPrompt.
 *
 * A 401 is not proof by itself: an endpoint behind a PIN, a token or
 * another service answers 401 for its own reasons while the person is
 * signed in. So a 401 only makes the app ASK whether there is still a
 * session; the prompt is shown when the answer is no.
 */

/** Our own API, and not the sign-in machinery itself (that would loop). */
export function isAppApiRequest(url: string, origin: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url, origin);
  } catch {
    return false;
  }
  if (parsed.origin !== origin) return false;
  if (!parsed.pathname.startsWith("/api/")) return false;
  return !parsed.pathname.startsWith("/api/auth/");
}

export function worthAskingTheSession(status: number, url: string, origin: string): boolean {
  return status === 401 && isAppApiRequest(url, origin);
}

/**
 * Where "Sign in again" goes: the sign-in page, coming back to the screen the
 * person is on. Opened beside the page, so what they typed stays where it is.
 */
export function signInAgainHref(signInPath: string, here: { pathname: string; search: string }) {
  const back = `${here.pathname}${here.search}`;
  return `${signInPath}?callbackUrl=${encodeURIComponent(back)}`;
}
