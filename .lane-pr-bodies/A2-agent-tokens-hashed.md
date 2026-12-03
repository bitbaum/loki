# feat(security): agent tokens stored hashed, scoped and expiring (migration 0143)

Branch: `fix/agent-tokens-hashed` (17a9e360) = PR A (`fix/sse-ticket`) + c5bdc707. **Stacked on A: merge A first**; the diff against A is only the token work.

`agent_tokens.token` was plaintext, scopeless and never expired, so every daily dump held live tokens. Now `token_hash` (sha256) + `token_prefix`, a scope per surface (legacy|runner|mcp|session), per-scope expiry on new mints, plaintext nulled by the migration. Existing tokens become scope `legacy` with full access; nothing is revoked or expired.

PR A's legacy `?token=` window is unaffected: the bridge still validates a ck_ token through the same lookup (hash).

Tests: `scripts/test/agent-token-scope.ts` (16 checks) and `scripts/test/sse-ticket.ts` (18 checks) pass on this branch.
Migration 0143 only; it does not touch 0141.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
