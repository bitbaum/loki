/**
 * The environment a build on LOKI'S engine runs Claude Code with.
 *
 * An OpenRouter key (`sk-or-…`) — the person's plan key (lib/plan-engine),
 * or a capped platform key for welcome builds — is reached through Claude
 * Code's gateway setting, so OpenRouter's own limit on that key caps the
 * build: `ANTHROPIC_BASE_URL` is OpenRouter's Anthropic-compatible endpoint
 * (no `/v1`: Claude Code appends `/v1/messages`), the key travels as
 * `ANTHROPIC_AUTH_TOKEN`, and `ANTHROPIC_API_KEY` is set EMPTY so Claude
 * Code never falls back to a direct Anthropic login
 * (openrouter.ai/docs/cookbook/coding-agents/claude-code-integration).
 *
 * Anything else is passed as a plain Anthropic key, as before; that is a key
 * nothing in Loki caps, so the platform's should be an OpenRouter key with a
 * limit (docs: Engines and the machine → Plans and prices).
 */
export const OPENROUTER_ANTHROPIC_BASE = "https://openrouter.ai/api";

export function lokiEngineEnv(key: string | null): { env: string; value: string }[] {
  const k = key?.trim();
  if (!k) return [];
  if (k.startsWith("sk-or-")) {
    return [
      { env: "ANTHROPIC_BASE_URL", value: OPENROUTER_ANTHROPIC_BASE },
      { env: "ANTHROPIC_AUTH_TOKEN", value: k },
      { env: "ANTHROPIC_API_KEY", value: "" },
    ];
  }
  return [{ env: "ANTHROPIC_API_KEY", value: k }];
}
