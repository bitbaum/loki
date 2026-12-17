/**
 * getGithubToken's owner-only fallback to GITHUB_ORG_TOKEN (2026-12-13 15:40:
 * the operator's linked GitHub token was revoked and every GitHub feature lost
 * its token). The operator, and only the operator, falls back to the org token
 * when their link is missing or GitHub refuses it; everyone else gets the
 * reconnect state. No database, no network; every token is an obvious fake.
 * Run: npx tsx scripts/test/github-token-owner-fallback.ts
 */
import assert from "node:assert/strict";

const OWNER = "00000000-0000-0000-0000-000000000001";
const OTHER = "00000000-0000-0000-0000-0000000000aa";
const ORG = "ghp_FAKEORG000000000000000000000000000";
const LINKED = "gho_FAKELINKED0000000000000000000000000";
const env = { LOKI_OPERATOR_USER_ID: OWNER, GITHUB_ORG_TOKEN: ORG } as NodeJS.ProcessEnv;
const noOrg = { LOKI_OPERATOR_USER_ID: OWNER } as NodeJS.ProcessEnv;

let calls = 0;
const github = (status: number): typeof fetch =>
  (async () => {
    calls++;
    return new Response("{}", { status });
  }) as typeof fetch;
const linked = (token: string | null) => async () => token;

async function main() {
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const { getGithubTokenState, githubTokenWorks, resetGithubTokenVerdicts } =
    await import("../../src/lib/github-token");
  const logs: string[] = [];
  for (const m of ["log", "info", "warn", "error", "debug"] as const) {
    console[m] = (...a: unknown[]) => void logs.push(a.map(String).join(" "));
  }
  const out = (s: string) => process.stdout.write(`${s}\n`);
  let n = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    resetGithubTokenVerdicts();
    calls = 0;
    await fn();
    n++;
    out(`  ✓ ${name}`);
  };
  out("github-token-owner-fallback");

  await check("owner with no linked token -> the org token", async () => {
    const s = await getGithubTokenState(OWNER, {
      readLinked: linked(null),
      env,
      fetchImpl: github(200),
    });
    assert.deepEqual(s, { token: ORG, source: "org-fallback" });
    assert.ok(logs.some((l) => l === "[github-token] owner fallback to org token used"));
  });

  await check("owner with a linked token GitHub accepts -> their own token", async () => {
    const s = await getGithubTokenState(OWNER, {
      readLinked: linked(LINKED),
      env,
      fetchImpl: github(200),
    });
    assert.deepEqual(s, { token: LINKED, source: "user" });
  });

  await check(
    "owner with a linked token that gets 401 -> the org token, verdict cached",
    async () => {
      const deps = { readLinked: linked(LINKED), env, fetchImpl: github(401), now: 1_000_000 };
      assert.deepEqual(await getGithubTokenState(OWNER, deps), {
        token: ORG,
        source: "org-fallback",
      });
      assert.deepEqual(await getGithubTokenState(OWNER, { ...deps, now: 1_060_000 }), {
        token: ORG,
        source: "org-fallback",
      });
      assert.equal(calls, 1, "a dead token is not retried on every call");
    },
  );

  await check("non-owner with no linked token -> no token, reconnect", async () => {
    const s = await getGithubTokenState(OTHER, {
      readLinked: linked(null),
      env,
      fetchImpl: github(200),
    });
    assert.deepEqual(s, { token: null, source: "reconnect" });
  });

  await check(
    "non-owner whose token got 401 -> no token, reconnect, never the org token",
    async () => {
      const deps = { readLinked: linked(LINKED), env, fetchImpl: github(401) };
      assert.equal(await githubTokenWorks(OTHER, deps), false, "Settings shows Needs reconnecting");
      const s = await getGithubTokenState(OTHER, deps);
      assert.deepEqual(s, { token: null, source: "reconnect" });
      assert.notEqual(s.token, ORG);
    },
  );

  await check(
    "non-owner with an unchecked linked token -> their token, no extra GitHub call",
    async () => {
      const s = await getGithubTokenState(OTHER, {
        readLinked: linked(LINKED),
        env,
        fetchImpl: github(200),
      });
      assert.deepEqual(s, { token: LINKED, source: "user" });
      assert.equal(calls, 0);
    },
  );

  await check("org token unset -> the owner gets the reconnect state too", async () => {
    const missing = await getGithubTokenState(OWNER, { readLinked: linked(null), env: noOrg });
    assert.deepEqual(missing, { token: null, source: "reconnect" });
    const dead = await getGithubTokenState(OWNER, {
      readLinked: linked(LINKED),
      env: noOrg,
      fetchImpl: github(401),
    });
    assert.deepEqual(dead, { token: null, source: "reconnect" });
  });

  await check("no operator configured -> nobody falls back", async () => {
    const s = await getGithubTokenState(OWNER, {
      readLinked: linked(null),
      env: { GITHUB_ORG_TOKEN: ORG } as NodeJS.ProcessEnv,
    });
    assert.deepEqual(s, { token: null, source: "reconnect" });
  });

  await check("GitHub down -> the owner keeps their own token, no fallback", async () => {
    const down = (async () => {
      calls++;
      throw new Error("ENOTFOUND");
    }) as typeof fetch;
    const s = await getGithubTokenState(OWNER, {
      readLinked: linked(LINKED),
      env,
      fetchImpl: down,
    });
    assert.deepEqual(s, { token: LINKED, source: "user" });
  });

  await check("githubTokenWorks asks about the linked token, never the fallback", async () => {
    assert.equal(
      await githubTokenWorks(OWNER, { readLinked: linked(null), env, fetchImpl: github(200) }),
      false,
    );
    assert.equal(calls, 0);
  });

  const all = logs.join("\n");
  assert.ok(!all.includes(ORG) && !all.includes(LINKED), "a token string reached the log");
  n++;
  out("  ✓ no token string in any log output");
  out(`\n${n} checks passed`);
}

main().catch((e) => {
  process.stderr.write(
    `${String(e instanceof Error ? e.stack : e)
      .split(ORG)
      .join("[org]")
      .split(LINKED)
      .join("[linked]")}\n`,
  );
  process.exitCode = 1;
});
