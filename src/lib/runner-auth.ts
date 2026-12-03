import { NextRequest } from "next/server";
import { getDefaultUser } from "@/db/queries/users";
import { validateAgentToken } from "@/db/queries/agent-tokens";
import { SURFACE_SCOPES } from "./agent-token-scope";
import { envAlias, envAliasBool } from "./brand-env";

function extractBearer(req: NextRequest): string | null {
  const auth = req.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7) : null;
}

function legacyDaemonTokenEnabled(): boolean {
  return Boolean(envAlias("DAEMON_TOKEN")) && envAliasBool("ALLOW_LEGACY_DAEMON_TOKEN");
}

/** Looks up the default user's ID for daemon-authenticated requests. */
export async function getRunnerUserId(): Promise<string | null> {
  const user = await getDefaultUser();
  return user?.id ?? null;
}

/**
 * Resolves userId for any bearer-authenticated request.
 * Prefers ck_* agent tokens; falls back to the legacy env token only when
 * explicitly opted in (see legacyDaemonTokenEnabled).
 */
export async function getBearerUserId(req: NextRequest): Promise<string | null> {
  const bearer = extractBearer(req);
  if (!bearer) return null;

  if (bearer.startsWith("ck_")) {
    const result = await validateAgentToken(bearer, SURFACE_SCOPES.runner);
    return result?.userId ?? null;
  }

  if (legacyDaemonTokenEnabled() && bearer === envAlias("DAEMON_TOKEN")) {
    return getRunnerUserId();
  }

  return null;
}
