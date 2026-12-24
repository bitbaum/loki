/**
 * Where a project's whole check runs, read and changed from Loki (PRD
 * compute-continuity R949). The setting is a file in the repository
 * (scripts/ci/where-checks-run.json), because the commands that ask it run
 * there. Loki changes it with a pull request, on the person's press, and never
 * by itself.
 *
 * Offered only where the file exists: written into a repository whose commands
 * do not read it, it would be a switch connected to nothing.
 *
 * Every function takes the call to GitHub, so tests run without a network.
 */
import { CHECKS_PLACE_FILE as FILE } from "@/config/checks-place";
import type { GithubCall } from "@/lib/prd/proposals";

/** Loki's own branches for this, so an open change is found again. */
const BRANCH = "loki/where-checks-run";

/** GitHub, any computer (`machine` null), or one computer by its own name. */
export type ChecksPlace = { whole: "github" } | { whole: "here"; machine: string | null };

export type ChecksPlaceRead =
  | { state: "ok"; place: ChecksPlace; waiting: { url: string; place: string } | null }
  | { state: "no-setting" }
  | { state: "unreadable" };

export type ChecksPlaceChange = { ok: true; url: string } | { ok: false; error: string };

/** The setting in a file's text; null when it holds none. */
export function placeIn(text: string): ChecksPlace | null {
  let raw: { whole?: unknown; machine?: unknown } | null;
  try {
    raw = JSON.parse(text) as typeof raw;
  } catch {
    return null;
  }
  if (raw?.whole === "github") return { whole: "github" };
  if (raw?.whole === "here")
    return { whole: "here", machine: typeof raw.machine === "string" ? raw.machine : null };
  return null;
}

export function placeWords(place: ChecksPlace): string {
  if (place.whole === "github") return "GitHub";
  return place.machine ?? "any computer";
}

/** The file with another place in it; what else it says is kept. */
export function withPlace(text: string, place: ChecksPlace, day: string): string {
  const { machine: _was, ...rest } = JSON.parse(text) as Record<string, unknown>;
  const why =
    place.whole === "github"
      ? "GitHub checks every pull request. Running the whole check on a computer as well repeats that work."
      : place.machine
        ? `The whole check runs on ${place.machine}. Other computers leave it alone.`
        : "Any computer may run the whole check.";
  const next = {
    ...rest,
    whole: place.whole,
    ...(place.whole === "here" && place.machine ? { machine: place.machine } : {}),
    decided: day,
    why,
  };
  return `${JSON.stringify(next, null, 2)}\n`;
}

type RepoFile = { text: string; sha: string };

async function readFile(call: GithubCall, repo: string): Promise<RepoFile | "none" | null> {
  const res = await call(`/repos/${repo}/contents/${FILE}`);
  if (res.status === 404) return "none";
  const body = res.json as { content?: unknown; sha?: unknown } | null;
  if (res.status !== 200 || typeof body?.content !== "string" || typeof body.sha !== "string")
    return null;
  return { text: Buffer.from(body.content, "base64").toString("utf8"), sha: body.sha };
}

type Pull = { html_url?: unknown; title?: unknown; head?: { ref?: unknown } };

/** Loki's own open change to the setting, if one waits. */
async function openChange(
  call: GithubCall,
  repo: string,
): Promise<{ url: string; place: string } | null> {
  const res = await call(`/repos/${repo}/pulls?state=open&per_page=100`);
  if (!Array.isArray(res.json)) return null;
  const pull = (res.json as Pull[]).find(
    (p) => typeof p.head?.ref === "string" && p.head.ref.startsWith(`${BRANCH}-`),
  );
  if (typeof pull?.html_url !== "string") return null;
  const place = typeof pull.title === "string" ? /runs on (.+)$/.exec(pull.title)?.[1] : null;
  return { url: pull.html_url, place: place ?? "another place" };
}

export async function readChecksPlace(call: GithubCall, repo: string): Promise<ChecksPlaceRead> {
  const file = await readFile(call, repo);
  if (file === null) return { state: "unreadable" };
  const place = file === "none" ? null : placeIn(file.text);
  if (!place) return { state: "no-setting" };
  return { state: "ok", place, waiting: await openChange(call, repo) };
}

const REFUSED = "GitHub did not take the change. Nothing was changed: try again.";

/** Open the pull request that moves the whole check to `place`. */
export async function proposeChecksPlace(
  call: GithubCall,
  repo: string,
  place: ChecksPlace,
  now: Date,
): Promise<ChecksPlaceChange> {
  const [file, waiting] = await Promise.all([readFile(call, repo), openChange(call, repo)]);
  if (waiting)
    return {
      ok: false,
      error: `A change to ${waiting.place} already waits. Merge or close it first.`,
    };
  if (file === null) return { ok: false, error: "GitHub could not be read. Try again." };
  const was = file === "none" ? null : placeIn(file.text);
  if (file === "none" || !was)
    return { ok: false, error: "This project's commands do not ask where checks run yet." };
  if (placeWords(was) === placeWords(place))
    return { ok: false, error: `The whole check already runs on ${placeWords(place)}.` };

  const info = await call(`/repos/${repo}`);
  const base = (info.json as { default_branch?: unknown } | null)?.default_branch;
  if (typeof base !== "string") return { ok: false, error: REFUSED };
  const tip = await call(`/repos/${repo}/git/ref/heads/${base}`);
  const sha = (tip.json as { object?: { sha?: unknown } } | null)?.object?.sha;
  if (typeof sha !== "string") return { ok: false, error: REFUSED };

  const branch = `${BRANCH}-${now.getTime().toString(36)}`;
  const made = await call(`/repos/${repo}/git/refs`, {
    method: "POST",
    body: { ref: `refs/heads/${branch}`, sha },
  });
  if (made.status !== 201)
    return {
      ok: false,
      error:
        made.status === 403 || made.status === 404
          ? "Your GitHub sign-in may read this repository, not change it."
          : REFUSED,
    };

  const title = `chore(checks): the whole check runs on ${placeWords(place)}`;
  const put = await call(`/repos/${repo}/contents/${FILE}`, {
    method: "PUT",
    body: {
      message: title,
      content: Buffer.from(
        withPlace(file.text, place, now.toISOString().slice(0, 10)),
        "utf8",
      ).toString("base64"),
      sha: file.sha,
      branch,
    },
  });
  const pull =
    put.status === 200
      ? await call(`/repos/${repo}/pulls`, {
          method: "POST",
          body: {
            title,
            head: branch,
            base,
            body: `Asked for in Loki, in this project's settings. It was ${placeWords(was)}. Everything that can start the whole check asks this file.`,
          },
        })
      : null;
  const url = (pull?.json as { html_url?: unknown } | null | undefined)?.html_url;
  if (pull?.status === 201 && typeof url === "string") return { ok: true, url };
  // The branch it just made holds nothing anyone asked to keep.
  await call(`/repos/${repo}/git/refs/heads/${branch}`, { method: "DELETE", body: {} });
  return { ok: false, error: REFUSED };
}
