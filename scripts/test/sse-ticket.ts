/**
 * The browser's SSE credential is a short-lived ticket, not an agent token.
 * Run: npx tsx scripts/test/sse-ticket.ts
 *
 * Before: the browser opened bridge.orangecat.ch/sse?token=ck_… with a
 * never-expiring, full-power agent token in the URL. Now:
 *   - the bridge takes ?ticket=sst_… (hash lookup, expiry) or an Authorization
 *     Bearer ck_… header, and refuses ?token= outright;
 *   - the ticket is useless to agent-token, MCP, runner and session auth;
 *   - the mint route never returns or mints a ck_ token;
 *   - no client file builds an SSE URL with token= or ck_.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

async function main() {
  process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/none"; // never connected to
  process.env.LOKI_DB_URL ??= process.env.DATABASE_URL;

  const {
    generateSseTicket,
    hashSseTicket,
    isSseTicket,
    SSE_TICKET_PREFIX,
    SSE_TICKET_TTL_SECONDS,
  } = await import("../../src/lib/sse-ticket");
  const bridgeTicket = await import("../../bridge/src/ticket");
  const {
    authenticateSse,
    validateTicket,
    legacyQueryTokenAllowed,
    legacyQueryTokenUseCount,
    resetLegacyQueryTokenUses,
    LEGACY_QUERY_TOKEN_UNTIL,
  } = await import("../../bridge/src/auth");
  const { resolveMcpCallerWith } = await import("../../src/lib/mcp/auth");
  const { validateAgentToken } = await import("../../src/db/queries/agent-tokens");

  let passed = 0;
  async function check(name: string, fn: () => void | Promise<void>) {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  }

  // ── a fake pool: sse_tickets rows keyed by hash, agent_tokens rows by token ──
  type Row = Record<string, unknown>;
  function fakePool(opts: { tickets?: Record<string, Row>; agentTokens?: Record<string, Row> }) {
    const queries: string[] = [];
    return {
      queries,
      pool: {
        query: async (sql: string, params: unknown[]) => {
          queries.push(sql);
          const key = String(params[0]);
          if (/FROM sse_tickets/.test(sql)) {
            const r = opts.tickets?.[key];
            return { rows: r ? [r] : [] };
          }
          if (/FROM agent_tokens/.test(sql)) {
            const r = opts.agentTokens?.[key];
            return { rows: r ? [r] : [] };
          }
          return { rows: [] };
        },
      } as never,
    };
  }

  const future = () => new Date(Date.now() + 60_000).toISOString();
  const past = () => new Date(Date.now() - 1_000).toISOString();
  const url = (qs: string) => new URL(`https://bridge.test/sse${qs}`);

  await check(
    "ticket format: sst_ prefix, never ck_, 5 minute TTL, hash agrees with the bridge",
    () => {
      const t = generateSseTicket();
      assert.ok(t.startsWith("sst_") && !t.startsWith("ck_"));
      assert.equal(SSE_TICKET_PREFIX, bridgeTicket.SSE_TICKET_PREFIX);
      assert.ok(bridgeTicket.TICKET_RE.test(t));
      assert.equal(hashSseTicket(t), bridgeTicket.hashTicket(t));
      assert.notEqual(hashSseTicket(t), t);
      assert.ok(isSseTicket(t) && !isSseTicket("ck_abc"));
      assert.equal(SSE_TICKET_TTL_SECONDS, 300);
    },
  );

  const ticket = generateSseTicket();
  const goodRow = { id: "t1", user_id: "u1", expires_at: future() };

  await check("bridge accepts a live ticket and returns its user", async () => {
    const { pool } = fakePool({ tickets: { [hashSseTicket(ticket)]: goodRow } });
    const r = await authenticateSse(pool, url(`?ticket=${ticket}`), {});
    assert.deepEqual(r.ok && r.userId, "u1");
  });

  await check("bridge looks the ticket up by hash, never the plaintext", async () => {
    const f = fakePool({ tickets: { [ticket]: goodRow } }); // only plaintext key present
    const r = await validateTicket(f.pool, ticket);
    assert.equal(r.ok, false);
  });

  await check("bridge refuses an expired ticket", async () => {
    const { pool } = fakePool({
      tickets: { [hashSseTicket(ticket)]: { ...goodRow, expires_at: past() } },
    });
    const r = await authenticateSse(pool, url(`?ticket=${ticket}`), {});
    assert.deepEqual(r, { ok: false, reason: "expired" });
  });

  await check("bridge refuses an unknown or malformed ticket", async () => {
    const { pool } = fakePool({});
    assert.deepEqual(await validateTicket(pool, generateSseTicket()), {
      ok: false,
      reason: "not-found",
    });
    assert.deepEqual(await validateTicket(pool, "sst_short"), { ok: false, reason: "malformed" });
    assert.deepEqual(await validateTicket(pool, "ck_" + "a".repeat(64)), {
      ok: false,
      reason: "malformed",
    });
  });

  const ck = "ck_" + "a".repeat(64);
  const agentRow = { id: "a1", user_id: "u9", scope: "runner", expires_at: null };

  const before = new Date("2026-12-10T00:00:00Z");
  const after = new Date("2026-12-18T00:00:00Z");

  await check("legacy window: one hard-coded date, pure function", () => {
    assert.equal(LEGACY_QUERY_TOKEN_UNTIL.toISOString(), "2026-12-18T00:00:00.000Z");
    assert.equal(legacyQueryTokenAllowed(new Date("2026-12-17T23:59:59Z")), true);
    assert.equal(legacyQueryTokenAllowed(after), false);
    assert.equal(legacyQueryTokenAllowed(new Date("2027-01-01T00:00:00Z")), false);
  });

  await check("before the date a valid ?token=ck_ is accepted and counted", async () => {
    resetLegacyQueryTokenUses();
    const f = fakePool({ agentTokens: { [ck]: agentRow } });
    const r = await authenticateSse(f.pool, url(`?token=${ck}`), {}, before);
    assert.deepEqual(r.ok && r.userId, "u9");
    assert.equal(legacyQueryTokenUseCount(), 1);
    // an invalid legacy token is not a use
    const bad = await authenticateSse(f.pool, url(`?token=ck_${"b".repeat(64)}`), {}, before);
    assert.equal(bad.ok, false);
    assert.equal(legacyQueryTokenUseCount(), 1);
    assert.equal(typeof legacyQueryTokenUseCount(), "number");
  });

  await check("from the date on ?token=ck_ is refused, never looked up or counted", async () => {
    resetLegacyQueryTokenUses();
    const f = fakePool({ agentTokens: { [ck]: agentRow } });
    const r = await authenticateSse(f.pool, url(`?token=${ck}`), {}, after);
    assert.deepEqual(r, { ok: false, reason: "token-in-query" });
    assert.equal(f.queries.length, 0, "the value must not even be looked up");
    assert.equal(legacyQueryTokenUseCount(), 0);
  });

  await check("?token= never rides along with a ticket or a Bearer header", async () => {
    resetLegacyQueryTokenUses();
    const f = fakePool({
      agentTokens: { [ck]: agentRow },
      tickets: { [hashSseTicket(ticket)]: goodRow },
    });
    const r1 = await authenticateSse(f.pool, url(`?ticket=${ticket}&token=${ck}`), {}, before);
    assert.equal(r1.ok, false);
    const r2 = await authenticateSse(
      f.pool,
      url(`?token=${ck}`),
      { authorization: `Bearer ${ck}` },
      before,
    );
    assert.equal(r2.ok, false);
    assert.equal(legacyQueryTokenUseCount(), 0);
  });

  await check("?ticket= and Bearer are unaffected by the date", async () => {
    const f = fakePool({
      agentTokens: { [ck]: agentRow },
      tickets: { [hashSseTicket(ticket)]: goodRow },
    });
    for (const now of [before, after]) {
      const t = await authenticateSse(f.pool, url(`?ticket=${ticket}`), {}, now);
      assert.equal(t.ok, true);
      const h = await authenticateSse(f.pool, url(""), { authorization: `Bearer ${ck}` }, now);
      assert.equal(h.ok, true);
    }
  });

  await check("bridge accepts Authorization: Bearer ck_ (desktop)", async () => {
    const { pool } = fakePool({ agentTokens: { [ck]: agentRow } });
    const r = await authenticateSse(pool, url(""), { authorization: `Bearer ${ck}` });
    assert.deepEqual(r.ok && r.userId, "u9");
  });

  await check(
    "bridge refuses a ticket sent as a Bearer header, and no credential at all",
    async () => {
      const { pool } = fakePool({ tickets: { [hashSseTicket(ticket)]: goodRow } });
      const r = await authenticateSse(pool, url(""), { authorization: `Bearer ${ticket}` });
      assert.equal(r.ok, false);
      assert.deepEqual(await authenticateSse(pool, url(""), {}), { ok: false, reason: "missing" });
    },
  );

  await check("validateAgentToken refuses a ticket before touching the database", async () => {
    assert.equal(await validateAgentToken(ticket), null);
    assert.equal(await validateAgentToken(""), null);
    assert.equal(await validateAgentToken("anything-without-ck-prefix"), null);
  });

  await check("MCP auth refuses a ticket even if the agent-token check would say yes", async () => {
    let asked = false;
    const r = await resolveMcpCallerWith(`Bearer ${ticket}`, {
      validateAgentToken: async () => {
        asked = true;
        return { userId: "u1" };
      },
      userIdForActor: async () => "u1",
      keys: (async () => {
        throw new Error("must not be reached");
      }) as never,
      issuer: "https://issuer.test",
      audience: "https://aud.test",
    });
    assert.equal(r.ok, false);
    assert.equal(asked, false);
  });

  // ── source scans ─────────────────────────────────────────────────────────────
  const read = (p: string) => readFileSync(p, "utf8");
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  await check(
    "runner and session bearer paths only ever hand a ck_ prefix to validateAgentToken",
    () => {
      for (const f of [
        "src/lib/runner-auth.ts",
        "src/lib/session.ts",
        "src/lib/private-zone-api.ts",
      ]) {
        const src = strip(read(f));
        const calls = src.match(/validateAgentToken\(/g)?.length ?? 0;
        const guarded =
          src.match(/startsWith\("ck_"\)[\s\S]{0,80}validateAgentToken\(/g)?.length ?? 0;
        assert.equal(calls, guarded, `${f}: every validateAgentToken call sits behind a ck_ check`);
      }
    },
  );

  await check("the mint route never returns or mints a ck_ token", () => {
    const src = strip(read("src/app/api/event-stream-token/route.ts"));
    assert.ok(!/createAgentToken|getReusableEventStreamToken|agent-tokens/.test(src));
    assert.ok(!/ck_/.test(src));
    assert.ok(/ticket/.test(src) && /no-store/.test(src));
    assert.ok(/getSessionUserId/.test(src) && !/getApiUserId|bearer/i.test(src));
  });

  function walk(dir: string, out: string[] = []): string[] {
    for (const name of readdirSync(dir)) {
      if (name === "node_modules" || name === ".next") continue;
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, out);
      else if (/\.(ts|tsx)$/.test(name)) out.push(p);
    }
    return out;
  }

  await check("no client file builds an SSE URL with token= or ck_", () => {
    const offenders: string[] = [];
    // desktop/src is checked on fix/desktop-sse-ticket (it still sends ?token= until that release).
    for (const f of [...walk("src"), ...walk("extension/src")]) {
      const src = strip(read(f));
      if (!/EventSource|BRIDGE_URL|bridgeUrl|sseUrl|sseBase/.test(src)) continue;
      if (/searchParams\.set\(\s*["']token["']/.test(src) || /[?&]token=/.test(src))
        offenders.push(f);
      if (/sseUrl[\s\S]{0,200}ck_|EventSource\([^)]*ck_/.test(src)) offenders.push(f);
    }
    assert.deepEqual(offenders, []);
    const es = strip(read("src/lib/event-stream.ts"));
    assert.ok(es.includes('searchParams.set("ticket"') && !es.includes('"token"'));
  });

  await check("the bridge exposes and logs only the count, never the token or URL", () => {
    const server = strip(read("bridge/src/server.ts"));
    const auth = strip(read("bridge/src/auth.ts"));
    assert.ok(/legacyQueryTokenUses:\s*legacyQueryTokenUseCount\(\)/.test(server));
    for (const src of [server, auth]) {
      for (const m of src.matchAll(/console\.\w+\(([\s\S]*?)\);/g)) {
        const body = m[1]!.replace(/\?token=|\?ticket=/g, "");
        assert.ok(!/\$\{[^}]*\b(token|ticket|url|req|rawToken)\b/.test(body), body);
      }
    }
  });

  console.log(`sse-ticket: ${passed} checks passed`);
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
