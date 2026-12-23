/**
 * The newest written checkpoint a repository's AGENTS.md links to
 * (`docs/handoffs/<date>-<name>.md`): the long form of a handoff, which an
 * agent connected from outside has no checkout to read it from.
 *
 * GitHub first, the mirror when GitHub does not show the file, like the record
 * files (lib/register/repo-records.ts). A private repository answers neither,
 * and that reads as "none", never as an error.
 */
import {
  SOURCE_GITHUB,
  SOURCE_GITHUB_RAW,
  SOURCE_MIRROR,
  githubRepoPath,
} from "@/lib/register/repo-records";

export const CHECKPOINT_MAX_CHARS = 8_000;
const READ_TIMEOUT_MS = 6_000;

export type Checkpoint = { path: string; url: string; text: string; truncated: boolean };

/** Dated names only: the date is what "newest" is read from. */
const LINKED = /docs\/handoffs\/(\d{4}-\d{2}-\d{2})[\w-]*\.md/g;

export function newestLinkedCheckpoint(agentsMd: string): string | null {
  const found = [...agentsMd.matchAll(LINKED)].map((m) => ({ path: m[0], date: m[1] }));
  // Of two on the same day, the one linked last is the later addition.
  return (
    found.reduce<{ path: string; date: string } | null>(
      (best, one) => (!best || one.date >= best.date ? one : best),
      null,
    )?.path ?? null
  );
}

async function readRepoFile(repo: string, path: string, fetcher: typeof fetch) {
  const sources = [
    [`${SOURCE_GITHUB_RAW}/${repo}/HEAD/${path}`, `${SOURCE_GITHUB}/${repo}/blob/HEAD/${path}`],
    [
      `${SOURCE_MIRROR}/${repo}/raw/branch/HEAD/${path}`,
      `${SOURCE_MIRROR}/${repo}/src/branch/HEAD/${path}`,
    ],
  ];
  for (const [raw, url] of sources) {
    try {
      const res = await fetcher(raw, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
      if (res.ok) return { text: await res.text(), url };
    } catch {
      // The next source is asked.
    }
  }
  return null;
}

export async function readCheckpoint(
  gitUrl: string | null | undefined,
  fetcher: typeof fetch = fetch,
): Promise<Checkpoint | null> {
  const repo = githubRepoPath(gitUrl);
  if (!repo) return null;
  const agents = await readRepoFile(repo, "AGENTS.md", fetcher);
  const path = agents && newestLinkedCheckpoint(agents.text);
  if (!path) return null;
  const file = await readRepoFile(repo, path, fetcher);
  if (!file?.text.trim()) return null;
  return {
    path,
    url: file.url,
    text: file.text.slice(0, CHECKPOINT_MAX_CHARS),
    truncated: file.text.length > CHECKPOINT_MAX_CHARS,
  };
}
