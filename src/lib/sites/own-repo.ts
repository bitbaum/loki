/**
 * A private repository on the person's OWN GitHub account, made with their own
 * sign-in: the one place it happens, for a site that is a row
 * (lib/sites/graduate.ts) and a site that is a folder (lib/previews/export.ts).
 */
import { GITHUB_API_BASE } from "@/lib/github-api";

export type Gh = <T>(
  method: string,
  path: string,
  token: string,
  body?: unknown,
) => Promise<{ status: number; body: T | null }>;

export const gh: Gh = async (method, path, token, body) => {
  const res = await fetch(`${GITHUB_API_BASE}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const parsed = await res.json().catch(() => null);
  return { status: res.status, body: parsed };
};

export type OwnRepo = {
  name: string;
  owner: { login: string };
  html_url: string;
  default_branch: string;
  private?: boolean;
};

export type OwnRepoFailure = {
  ok: false;
  status: number;
  code: "needs-github" | "name-taken" | "github";
  error: string;
};

export async function createOwnRepo(
  call: Gh,
  token: string,
  input: { name: string; description: string; autoInit: boolean },
): Promise<{ ok: true; repo: OwnRepo } | OwnRepoFailure> {
  const made = await call<OwnRepo>("POST", "/user/repos", token, {
    name: input.name,
    description: input.description,
    private: true,
    auto_init: input.autoInit,
  });
  if (made.status === 201 && made.body) return { ok: true, repo: made.body };
  if (made.status === 401 || made.status === 403)
    return {
      ok: false,
      status: 502,
      code: "needs-github",
      error:
        "GitHub did not let Loki make a repository with your sign-in. Connect GitHub again and allow repositories.",
    };
  if (made.status === 422)
    return {
      ok: false,
      status: 409,
      code: "name-taken",
      error: `GitHub could not create “${input.name}”. Check whether that repository already exists on your account.`,
    };
  return {
    ok: false,
    status: 502,
    code: "github",
    error: `GitHub refused the new repository (${made.status}).`,
  };
}
