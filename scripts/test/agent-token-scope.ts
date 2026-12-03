/**
 * Agent tokens are stored hashed, carry a scope, and expire.
 * Run: npx tsx scripts/test/agent-token-scope.ts
 *
 * Before: agent_tokens.token held the plaintext ck_ (so every daily dump held
 * live tokens), had no scope, and expires_at was null on every row. Now:
 *   - lookup is by SHA-256; a row with no hash (an old app instance's write) is
 *     found by plaintext once, then hashed and its plaintext nulled;
 *   - every surface accepts only its own scopes (plus legacy); wrong scope and
 *     expired are refused, in the app and in the bridge;
 *   - new mints store hash + prefix only, with a per-scope expiry;
 *   - no response carries a full token except the one that mints it.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

async function main() {
  const scope = await import("../../src/lib/agent-token-scope");
  const { findAgentTokenRow, tokenUsableHere } = await import("../../src/lib/agent-token-lookup");
  const bridgeAuth = await import("../../bridge/src/auth");
  const { hashTicket } = await import("../../bridge/src/ticket");

  let passed = 0;
  const check = async (name: string, fn: () => void | Promise<void>) => {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  };
  const read = (p: string) => readFileSync(p, "utf8");
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  const ck = "ck_" + "b".repeat(64);
  const row = (over: Partial<{ scope: string; expiresAt: Date | null }> = {}) => ({
    id: "r1",
    userId: "u1",
    orgId: null,
    scope: "runner",
    expiresAt: null as Date | null,
    ...over,
  });

  function lookups(opts: {
    hashed?: Record<string, ReturnType<typeof row>>;
    plain?: Record<string, ReturnType<typeof row>>;
  }) {
    const backfilled: Array<{ id: string; token: string }> = [];
    return {
      backfilled,
      l: {
        byHash: async (h: string) => opts.hashed?.[h] ?? null,
        byLegacyPlaintext: async (t: string) => opts.plain?.[t] ?? null,
        backfill: async (id: string, token: string) => void backfilled.push({ id, token }),
      },
    };
  }

  await check("hash is sha256 hex, prefix is 8 chars, bridge hash agrees", () => {
    const h = scope.hashAgentToken(ck);
    assert.match(h, /^[a-f0-9]{64}$/);
    assert.equal(h, hashTicket(ck));
    assert.equal(scope.agentTokenPrefix(ck), "ck_bbbbb");
    assert.equal(scope.agentTokenPrefix(ck).length, 8);
  });

  await check("hashed lookup works and never needs the plaintext", async () => {
    const f = lookups({ hashed: { [scope.hashAgentToken(ck)]: row() } });
    const r = await findAgentTokenRow(ck, f.l);
    assert.equal(r?.userId, "u1");
    assert.equal(f.backfilled.length, 0);
  });

  await check(
    "a legacy plaintext-only row (hash null) still validates and is backfilled",
    async () => {
      const f = lookups({ plain: { [ck]: row({ scope: "legacy" }) } });
      const r = await findAgentTokenRow(ck, f.l);
      assert.equal(r?.id, "r1");
      await new Promise((r2) => setTimeout(r2, 0));
      assert.deepEqual(f.backfilled, [{ id: "r1", token: ck }]);
    },
  );

  await check("unknown tokens, non-ck_ values and SSE tickets resolve to nothing", async () => {
    const f = lookups({});
    assert.equal(await findAgentTokenRow(ck, f.l), null);
    assert.equal(await findAgentTokenRow("sst_" + "a".repeat(64), f.l), null);
    assert.equal(await findAgentTokenRow("whatever", f.l), null);
  });

  await check("every surface accepts its scopes plus legacy and refuses every other", () => {
    const expected: Record<string, string[]> = {
      api: ["legacy", "runner", "session"],
      runner: ["legacy", "runner"],
      mcp: ["legacy", "mcp"],
      bridge: ["legacy", "runner"],
      tokenSession: ["legacy", "session"],
    };
    for (const [surface, accepted] of Object.entries(scope.SURFACE_SCOPES)) {
      assert.ok(accepted.includes("legacy"), `${surface} accepts legacy`);
      assert.deepEqual([...accepted], expected[surface]);
      for (const s of scope.AGENT_TOKEN_SCOPES) {
        assert.equal(
          tokenUsableHere(row({ scope: s }), accepted),
          accepted.includes(s as never),
          `${surface} x ${s}`,
        );
      }
    }
    assert.equal(tokenUsableHere(row({ scope: "weird" }), scope.SURFACE_SCOPES.api), false);
    assert.equal(tokenUsableHere(row({ scope: "sse" }), scope.SURFACE_SCOPES.api), false);
  });

  await check("an expired token is refused on every surface", () => {
    const gone = row({ scope: "legacy", expiresAt: new Date(Date.now() - 1000) });
    for (const accepted of Object.values(scope.SURFACE_SCOPES)) {
      assert.equal(tokenUsableHere(gone, accepted), false);
    }
    assert.equal(
      tokenUsableHere(row({ scope: "legacy", expiresAt: null }), scope.SURFACE_SCOPES.mcp),
      true,
    );
  });

  await check(
    "new mints expire: runner 180d, mcp 90d, session 1d; no mintable scope is legacy",
    () => {
      const now = new Date("2026-12-04T00:00:00Z");
      const days = (s: "runner" | "mcp" | "session") =>
        Math.round((scope.expiryForScope(s, now).getTime() - now.getTime()) / 86_400_000);
      assert.deepEqual([days("runner"), days("mcp"), days("session")], [180, 90, 1]);
      assert.ok(!(scope.MINTABLE_SCOPES as readonly string[]).includes("legacy"));
      assert.ok(
        scope.isMintableScope("mcp") &&
          !scope.isMintableScope("legacy") &&
          !scope.isMintableScope("sse"),
      );
    },
  );

  // ── the bridge, against a fake pool ────────────────────────────────────────
  type R = Record<string, unknown>;
  function fakePool(opts: { hashed?: Record<string, R>; plain?: Record<string, R> }) {
    const writes: string[] = [];
    return {
      writes,
      pool: {
        query: async (sql: string, params: unknown[]) => {
          if (/^\s*UPDATE/.test(sql)) {
            writes.push(sql.replace(/\s+/g, " ").trim());
            return { rows: [] };
          }
          if (/token_hash = \$1/.test(sql)) {
            const r = opts.hashed?.[String(params[0])];
            return { rows: r ? [r] : [] };
          }
          if (/token_hash IS NULL/.test(sql)) {
            const r = opts.plain?.[String(params[0])];
            return { rows: r ? [r] : [] };
          }
          return { rows: [] };
        },
      } as never,
    };
  }
  const bRow = (over: R = {}) => ({
    id: "a1",
    user_id: "u9",
    scope: "runner",
    expires_at: null,
    ...over,
  });
  const future = () => new Date(Date.now() + 60_000).toISOString();

  await check("bridge accepts a hashed runner/legacy token", async () => {
    for (const s of ["runner", "legacy"]) {
      const { pool } = fakePool({ hashed: { [hashTicket(ck)]: bRow({ scope: s }) } });
      const r = await bridgeAuth.validateToken(pool, ck);
      assert.equal(r.ok && r.userId, "u9", s);
    }
  });

  await check("bridge refuses mcp and session scopes, and unknown ones", async () => {
    for (const s of ["mcp", "session", "sse", "weird"]) {
      const { pool } = fakePool({ hashed: { [hashTicket(ck)]: bRow({ scope: s }) } });
      assert.deepEqual(
        await bridgeAuth.validateToken(pool, ck),
        { ok: false, reason: "wrong-scope" },
        s,
      );
    }
  });

  await check("bridge refuses an expired token, even a legacy one", async () => {
    const { pool } = fakePool({
      hashed: {
        [hashTicket(ck)]: bRow({
          scope: "legacy",
          expires_at: new Date(Date.now() - 1000).toISOString(),
        }),
      },
    });
    assert.deepEqual(await bridgeAuth.validateToken(pool, ck), { ok: false, reason: "expired" });
    const live = fakePool({ hashed: { [hashTicket(ck)]: bRow({ expires_at: future() }) } });
    assert.equal((await bridgeAuth.validateToken(live.pool, ck)).ok, true);
  });

  await check("bridge: a null-hash plaintext row validates once and is backfilled", async () => {
    const f = fakePool({ plain: { [ck]: bRow({ scope: "legacy" }) } });
    assert.equal((await bridgeAuth.validateToken(f.pool, ck)).ok, true);
    assert.ok(
      f.writes.some((w) => /SET token_hash = \$2, token_prefix = \$3, token = NULL/.test(w)),
    );
    assert.ok(!(await bridgeAuth.validateToken(fakePool({}).pool, ck)).ok);
  });

  await check("bridge scopes equal SURFACE_SCOPES.bridge", () => {
    assert.deepEqual([...bridgeAuth.BRIDGE_TOKEN_SCOPES], [...scope.SURFACE_SCOPES.bridge]);
  });

  // ── wiring: each surface passes its own scopes ─────────────────────────────
  await check("each surface validates with its own scopes", () => {
    assert.match(
      strip(read("src/lib/runner-auth.ts")),
      /validateAgentToken\(bearer, SURFACE_SCOPES\.runner\)/,
    );
    assert.match(
      strip(read("src/lib/mcp/auth.ts")),
      /validateAgentToken\(t, SURFACE_SCOPES\.mcp\)/,
    );
    assert.match(strip(read("src/db/queries/token-sessions.ts")), /SURFACE_SCOPES\.tokenSession/);
    const q = strip(read("src/db/queries/agent-tokens.ts"));
    assert.match(q, /accepted: readonly AgentTokenScope\[\] = SURFACE_SCOPES\.api/);
  });

  // ── storage and responses ──────────────────────────────────────────────────
  await check("createAgentToken stores hash + prefix + scope + expiry, never the plaintext", () => {
    const q = strip(read("src/db/queries/agent-tokens.ts"));
    const mint = q.slice(
      q.indexOf("export async function createAgentToken"),
      q.indexOf("export async function listAgentTokens"),
    );
    assert.match(mint, /token: null/);
    assert.match(mint, /tokenHash: hashAgentToken\(token\)/);
    assert.match(mint, /tokenPrefix: agentTokenPrefix\(token\)/);
    assert.match(mint, /expiresAt: expiryForScope\(scope\)/);
  });

  await check("no response carries a full token except the one that mints it", () => {
    const route = strip(read("src/app/api/agent-tokens/route.ts"));
    const get = route.slice(
      route.indexOf("export async function GET"),
      route.indexOf("export async function POST"),
    );
    assert.match(get, /token: _token, tokenHash: _hash/, "list drops the token and its hash");
    const post = route.slice(
      route.indexOf("export async function POST"),
      route.indexOf("export async function DELETE"),
    );
    assert.match(
      post,
      /NextResponse\.json\(\{\s*token,/,
      "only the mint response returns the token",
    );
    assert.match(post, /prefix: record\.tokenPrefix/);
    const es = strip(read("src/app/api/event-stream-token/route.ts"));
    assert.ok(!/token:/.test(es) && /ticket/.test(es));
  });

  await check(
    "migration 0143 is idempotent, backfills, then nulls the plaintext, and revokes nothing",
    () => {
      const sql = read("drizzle/0143_agent_tokens_hashed_scoped.sql");
      assert.match(sql, /ADD COLUMN IF NOT EXISTS "token_hash"/);
      assert.match(sql, /ADD COLUMN IF NOT EXISTS "scope" text DEFAULT 'legacy' NOT NULL/);
      assert.match(sql, /ALTER COLUMN "token" DROP NOT NULL/);
      assert.match(sql, /encode\(sha256\("token"::bytea\), 'hex'\)/);
      assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS/);
      assert.ok(
        sql.indexOf('SET "token_hash"') < sql.indexOf('SET "token" = NULL'),
        "backfill before nulling",
      );
      assert.ok(
        !/expires_at|DELETE FROM|DROP TABLE|DROP COLUMN/i.test(sql.replace(/--.*$/gm, "")),
        "no expiry change, no revoke",
      );
    },
  );

  console.log(`agent-token-scope: ${passed} checks passed`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
