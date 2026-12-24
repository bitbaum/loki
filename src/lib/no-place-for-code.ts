import { APP_URL } from "@/config/brand";
import { isCloneableGitUrl } from "@/lib/git-url";

/**
 * A project with no folder and no repository has nowhere for an agent to
 * work. A task sent to one opened a run, launched an agent into a directory
 * that did not exist, and read "Not running" ten minutes later with no
 * reason. What counts as a place, and the one sentence said when there is
 * none, are here: the dispatcher, Implement and the count on Control all read
 * them. Pure, no database.
 */
export function hasPlaceForCode(p: { dirPath?: string | null; gitUrl?: string | null }): boolean {
  return Boolean(p.dirPath) || isCloneableGitUrl(p.gitUrl);
}

/** The code a refused dispatch carries, for a caller that offers its own next step. */
export const NO_PLACE_FOR_CODE = "no-place-for-code";

export type NoPlaceRefusal = {
  status: 422;
  body: {
    ok: false;
    error: string;
    code: typeof NO_PLACE_FOR_CODE;
    /** The project's page: it offers both ways forward the sentence names. */
    nextUrl: string;
  };
};

/** `gitUrl`: a repository that is connected, on a host Loki cannot clone from
 *  by itself. "Has no code yet" would be untrue of it. */
export function noPlaceForCodeRefusal(
  name: string,
  projectId: string | null,
  gitUrl?: string | null,
): NoPlaceRefusal {
  return {
    status: 422,
    body: {
      ok: false,
      error: gitUrl
        ? `The repository of ${name} is not on GitHub, so Loki cannot open it by itself. Connect a repository on GitHub, or start with a website preview.`
        : `${name} has no code yet, so there is nowhere for an agent to work. Start with a website preview, or connect a repository.`,
      code: NO_PLACE_FOR_CODE,
      nextUrl: `${APP_URL}/projects${projectId ? `/${projectId}` : ""}`,
    },
  };
}

/** Control's line for such projects; null when every project has a place. */
export function noPlaceForCodeLine(count: number): string | null {
  if (count <= 0) return null;
  return count === 1
    ? "1 project has no place for code yet"
    : `${count} projects have no place for code yet`;
}
