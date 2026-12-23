import { NextRequest, NextResponse } from "next/server";
import { getApiUserId } from "@/lib/session";
import { getGithubToken } from "@/lib/github-token";
import { githubAsk, readPullChecks, type PullChecks } from "@/lib/ci-checks-read";
import { loadSessionIndex } from "@/lib/session-index-load";

export type PullLifeRead = PullChecks & {
  /** The sessions on its branch: who pushes the fixes. */
  sessions: Array<{ title: string; url: string; live: boolean }>;
};

/**
 * GET /api/in-flight/checks?repo=owner/name&pr=12 — one pull request's checks
 * and the tests that failed, by name. Read with the person's own GitHub
 * sign-in, so GitHub decides what they may see.
 */
export async function GET(req: NextRequest) {
  const userId = await getApiUserId();
  if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const repo = req.nextUrl.searchParams.get("repo") ?? "";
  const pr = Number(req.nextUrl.searchParams.get("pr"));
  if (!/^[\w-]+\/(?!\.+$)[\w.-]+$/.test(repo) || !Number.isInteger(pr) || pr < 1)
    return NextResponse.json({ error: "Which pull request?" }, { status: 400 });
  const token = await getGithubToken(userId).catch(() => null);
  if (!token) return NextResponse.json({ error: "GitHub is not connected." }, { status: 409 });
  const [read, index] = await Promise.all([
    readPullChecks(githubAsk(token), repo, pr).catch(() => null),
    loadSessionIndex(userId).catch(() => null),
  ]);
  if (!read) return NextResponse.json({ error: "GitHub could not be read." }, { status: 502 });
  const life: PullLifeRead = {
    ...read,
    sessions: (index ?? [])
      .filter((s) => read.branch && s.branch === read.branch && s.openUrl)
      .slice(0, 3)
      .map((s) => ({
        title: s.title || s.tab || "A session",
        url: s.openUrl!,
        live: s.liveness.startsWith("live"),
      })),
  };
  return NextResponse.json(life, { headers: { "Cache-Control": "private, no-store" } });
}
