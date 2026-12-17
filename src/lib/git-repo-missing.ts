/**
 * A project's repository that git cannot find.
 *
 * Dev Nerd (2026-12): the runner cloned github.com/bitbaum/nerd, which does
 * not exist, and the run failed with the raw `no checkout of "nerd" on this
 * builder: git failed while cloning …`, which says neither what is wrong nor
 * what to do. GitHub answers a missing repository and one the token cannot
 * see the same way (404, "Repository not found"), so the text names both and
 * the two fixes: point the project at the right repository, or create it (or
 * give Loki's GitHub access to it).
 *
 * Pure: the runner and the server both load it. The text ends with "nothing
 * was launched here", which auto-reimplement-policy reads as a workspace
 * problem: a second attempt on the same repository URL cannot help.
 */

/** The words a run's failure text carries when the repository was not found. */
export const REPO_MISSING = "Repository not found";

/** git / gh / ssh output that means the repository is missing or not visible to this credential. */
const MISSING =
  /Repository not found|repository '[^']*' (?:not found|does not exist)|ERROR: Repository not found|does not appear to be a git repository|requested URL returned error: (?:403|404)|\bHTTP (?:403|404)\b|Could not resolve to a Repository|could not read Username for '[^']*': terminal prompts disabled|Please make sure you have the correct access rights\s+and the repository exists/i;

/** Does what git said mean the repository is missing or not accessible? */
export function isRepoMissing(text: string | null | undefined): boolean {
  return typeof text === "string" && MISSING.test(text);
}

/** `https://github.com/bitbaum/nerd.git` → `github.com/bitbaum/nerd`; anything else as it came, without credentials. */
export function repoLabel(url: string | null | undefined): string | null {
  const raw = url?.trim();
  if (!raw) return null;
  const ssh = /^[\w.-]+@([\w.-]+):(.+?)(?:\.git)?\/?$/.exec(raw);
  if (ssh) return `${ssh[1]}/${ssh[2]}`;
  try {
    const u = new URL(raw);
    return `${u.host}${u.pathname.replace(/\.git\/?$/, "").replace(/\/$/, "")}`;
  } catch {
    return raw.replace(/^[^@/]+@/, "");
  }
}

/**
 * The failure text for a repository git could not find: what was being done,
 * the two possible causes, and how to fix each in Loki or on GitHub.
 */
export function repoMissingText(opts: {
  repoUrl: string | null | undefined;
  doing: string;
  project?: string | null;
}): string {
  const repo = repoLabel(opts.repoUrl);
  const which = repo ? `The repository ${repo}` : "The project's repository";
  const project = opts.project ? `"${opts.project}"` : "the project";
  return (
    `${REPO_MISSING} while ${opts.doing}: ${which} does not exist, or the GitHub access ` +
    `this builder uses cannot see it. To fix it: if ${project}'s code lives in another ` +
    `repository, change its GitHub address in Settings → Your projects; if the repository ` +
    `is new, create ${repo ?? "it"} on GitHub; if it is private, give Loki's GitHub access ` +
    `to it. Then dispatch again. Nothing was launched here.`
  );
}

/** Does a stored failure text say the repository was not found? */
export function saysRepoMissing(text: string | null | undefined): boolean {
  return typeof text === "string" && text.includes(`${REPO_MISSING} while `);
}
