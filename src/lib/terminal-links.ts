/**
 * The links worth a bar under the terminal (R44): work to open (a pull
 * request, a branch, a preview, a live site, a local server). Documentation
 * and the rest stay clickable in the terminal itself.
 */
const REPO_WORK = /^\/[^/]+\/[^/]+\/(pull|pulls|tree|compare|commit|actions|issues)\b/;
const OWN_HOSTS = /(^|\.)(orangecat\.ch|vercel\.app|localhost)$|^127\.0\.0\.1$|^0\.0\.0\.0$/;

export function isWorkLink(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (OWN_HOSTS.test(u.hostname)) return true;
  if (u.hostname === "claude.ai") return u.pathname.includes("/artifact");
  return REPO_WORK.test(u.pathname);
}
