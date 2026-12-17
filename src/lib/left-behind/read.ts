/**
 * Reads what the "nothing abandoned" list needs from the source mirror: every
 * branch's tip with its time. Read-only, no token (see src/lib/prd/mirror.ts).
 */
import { SOURCE_MIRROR } from "@/lib/register/repo-records";
import type { BranchTip } from "./model";

const API = `${SOURCE_MIRROR}/api/v1/repos`;
const READ_TIMEOUT_MS = 8_000;
const PAGE_SIZE = 100;
const PAGES = 5;

type MirrorBranch = {
  name: string;
  protected?: boolean;
  commit?: { id?: string; message?: string; timestamp?: string };
};

/** Every branch but the ones named in `skip`. Null when the mirror did not answer. */
export async function readBranchTips(
  repoPath: string,
  skip: readonly string[],
  fetcher: typeof fetch = fetch,
): Promise<BranchTip[] | null> {
  const not = new Set(skip);
  const out: BranchTip[] = [];
  for (let page = 1; page <= PAGES; page++) {
    let branches: unknown;
    try {
      const res = await fetcher(`${API}/${repoPath}/branches?limit=${PAGE_SIZE}&page=${page}`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(READ_TIMEOUT_MS),
      });
      branches = res.ok ? await res.json() : null;
    } catch {
      branches = null;
    }
    if (!Array.isArray(branches)) return page === 1 ? null : out;
    for (const b of branches as MirrorBranch[]) {
      if (not.has(b.name) || b.protected || !b.commit?.id) continue;
      out.push({
        name: b.name,
        sha: b.commit.id,
        at: b.commit.timestamp ?? null,
        title: (b.commit.message ?? "").split("\n")[0]!.trim(),
      });
    }
    if (branches.length < PAGE_SIZE) break;
  }
  return out;
}
