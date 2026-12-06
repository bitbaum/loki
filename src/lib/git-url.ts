/**
 * Pure git-URL helpers — SSOT for "can a runner materialize this workspace by
 * cloning?". Used by dispatch routing (execution-access) and the box-runner's
 * workspace prep (box-workspace), so the two can never disagree about what is
 * cloneable. No imports: safe in any bundle.
 */

/** Normalize git URLs to https://github.com/owner/repo for unattended clone. */
export function normalizeGitHubCloneUrl(gitUrl: string): string | null {
  const trimmed = gitUrl.trim();
  const ssh = trimmed.match(/^git@github\.com:([^/]+\/[^/]+?)(?:\.git)?$/);
  if (ssh) return `https://github.com/${ssh[1]}.git`;
  if (/^https:\/\/github\.com\/[^/]+\/[^/]+/.test(trimmed)) return trimmed;
  return null;
}

/**
 * Code Loki keeps itself, with no GitHub repository behind it: `loki://code/<slug>`.
 * The runner that first materializes the project creates a private bare repository
 * for it on its own disk and clones that (box-workspace `ensureLokiCodeCheckout`).
 * Added 2026-11-19 when the GitHub organisation could no longer create
 * repositories (HTTP 422) and "Make it happen" stopped at "Making a place for
 * the code" for every new project.
 */
const LOKI_CODE_URL = /^loki:\/\/code\/([a-z0-9][a-z0-9._-]{0,99})$/;

export function lokiCodeUrl(slug: string): string {
  return `loki://code/${slug}`;
}

/** The slug of a Loki-kept code URL, or null for anything else. */
export function parseLokiCodeUrl(gitUrl: string | null | undefined): string | null {
  const m = (gitUrl ?? "").trim().match(LOKI_CODE_URL);
  return m && !m[1].includes("..") ? m[1] : null;
}

/** True when a runner WITHOUT the project's directory could still obtain the
 *  workspace (unattended GitHub clone, or Loki-kept code it makes itself). */
export function isCloneableGitUrl(gitUrl: string | null | undefined): boolean {
  return (
    !!gitUrl && (normalizeGitHubCloneUrl(gitUrl) !== null || parseLokiCodeUrl(gitUrl) !== null)
  );
}
