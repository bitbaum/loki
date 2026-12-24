/**
 * What the PRD page asks GitHub and the live site (R5.6.2): whether a merge
 * commit's tests passed, and which commit production runs. Asked with the
 * token a read of this repository may use, so GitHub decides what is seen.
 */
import { githubGraph } from "@/lib/ci-checks-read";
import { readLiveVersion } from "@/lib/in-flight/live";
import { readCommitTests, type AskedCommit, type CommitTests } from "@/lib/prompts/commit-checks";
import { githubRepoPath } from "@/lib/register/repo-records";
import { repoTokenFor } from "@/lib/run-evidence-live";

export type BuildReader = {
  /** Null when no GitHub account or server token can be asked. */
  tests: (commits: readonly AskedCommit[]) => Promise<Map<string, CommitTests> | null>;
  /** The commit the project's own site says it runs. Null when it says none. */
  live: () => Promise<string | null>;
};

const LIVE_KEPT_MS = 60_000;
const liveKept = new Map<string, { at: number; commit: string | null }>();
const LIVE_KEPT_MAX = 200;

async function liveCommitOf(url: string, repo: string): Promise<string | null> {
  const key = `${repo}@${url}`;
  const had = liveKept.get(key);
  if (had && Date.now() - had.at < LIVE_KEPT_MS) return had.commit;
  const commit = (await readLiveVersion(url, repo).catch(() => null))?.sha ?? null;
  if (liveKept.size >= LIVE_KEPT_MAX) liveKept.delete(liveKept.keys().next().value!);
  liveKept.set(key, { at: Date.now(), commit });
  return commit;
}

export function buildReaderFor(
  userId: string,
  gitUrl: string | null | undefined,
  liveUrl?: string | null,
): BuildReader {
  const repo = gitUrl ? githubRepoPath(gitUrl) : null;
  return {
    tests: async (commits) => {
      if (!gitUrl || !repo) return null;
      const token = await repoTokenFor(userId, gitUrl);
      return token ? readCommitTests(githubGraph(token), repo, commits) : null;
    },
    live: async () => (repo && liveUrl ? liveCommitOf(liveUrl, repo) : null),
  };
}
