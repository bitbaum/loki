/**
 * What an agent token (`ck_…`) is FOR, and how it is stored.
 *
 * One source of truth for: the scope list, each surface's accepted scopes, how
 * long a new token of each scope lives, the hash it is stored under and the
 * prefix shown in the UI. The bridge (a separate package) keeps its own copy of
 * the bridge row; scripts/test/agent-token-scope.ts keeps them equal.
 *
 * Storage: only SHA-256(token) (`token_hash`) and the first 8 characters
 * (`token_prefix`, for display) are kept. Plain SHA-256 is right for a 32-byte
 * random secret: nothing to brute-force, and no extra secret to manage. The
 * full token exists only in the one response that mints it.
 *
 * 'legacy' = a token minted before scopes existed: it keeps its full access and
 * never expires until Platform re-mints it with a real scope. New mints are
 * never 'legacy'.
 */
import { createHash } from "crypto";

export const AGENT_TOKEN_SCOPES = ["legacy", "runner", "mcp", "session"] as const;
export type AgentTokenScope = (typeof AGENT_TOKEN_SCOPES)[number];

/** Scopes a new token can be minted with (everything but 'legacy'). */
export const MINTABLE_SCOPES = ["runner", "mcp", "session"] as const;
export type MintableScope = (typeof MINTABLE_SCOPES)[number];

export function isMintableScope(value: unknown): value is MintableScope {
  return typeof value === "string" && (MINTABLE_SCOPES as readonly string[]).includes(value);
}

/** How long a NEW token of each scope lives, in days. */
export const AGENT_TOKEN_TTL_DAYS: Record<MintableScope, number> = {
  runner: 180,
  mcp: 90,
  session: 1,
};

export const DEFAULT_MINT_SCOPE: MintableScope = "runner";

/** Scopes each surface accepts, besides 'legacy'-as-listed. A wrong scope is refused. */
export const SURFACE_SCOPES = {
  /** The general API: session.ts bearer, private-zone API, doctor. */
  api: ["legacy", "runner", "session"],
  /** Runner / Fleet Runner bearer (runner-auth.ts). */
  runner: ["legacy", "runner"],
  /** The MCP server. */
  mcp: ["legacy", "mcp"],
  /** The SSE bridge's Authorization: Bearer path (bridge/src/auth.ts). */
  bridge: ["legacy", "runner"],
  /** POST /api/token-session: swapping a token for a browser-session link. */
  tokenSession: ["legacy", "session"],
} as const satisfies Record<string, readonly AgentTokenScope[]>;
export type AgentTokenSurface = keyof typeof SURFACE_SCOPES;

export function hashAgentToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** The first 8 characters, including "ck_": enough to recognise a token, useless to use it. */
export function agentTokenPrefix(token: string): string {
  return token.slice(0, 8);
}

export function expiryForScope(scope: MintableScope, now: Date = new Date()): Date {
  return new Date(now.getTime() + AGENT_TOKEN_TTL_DAYS[scope] * 86_400_000);
}
