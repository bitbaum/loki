/**
 * githubOrgTokenWorks: is the server's GitHub token (GITHUB_ORG_TOKEN), the
 * one coding sessions push with, still accepted? Mocked fetch, fake token.
 * Run: npx tsx scripts/test/github-org-token-health.ts
 */
import assert from "node:assert/strict";
import {
  githubOrgTokenWorks,
  orgTokenHealthWords,
  resetOrgTokenHealthCache,
  ORG_TOKEN_CHECK_TTL_MS,
} from "../../src/lib/github-org-token";
import { ALERT_TYPES } from "../../src/config/alert-types";

const FAKE = "ghp_FAKE0000000000000000000000000000";
let calls = 0;
let seenAuth = "";
const answer = (status: number): typeof fetch =>
  (async (_url: unknown, init?: RequestInit) => {
    calls++;
    seenAuth = String((init?.headers as Record<string, string>)?.Authorization ?? "");
    return new Response("{}", { status });
  }) as typeof fetch;
const thrower: typeof fetch = (async () => {
  calls++;
  throw new Error("getaddrinfo ENOTFOUND api.github.com");
}) as typeof fetch;

async function main() {
  // The alert module reads the db client at import; nothing here queries it.
  process.env.DATABASE_URL ||= "postgres://test:test@127.0.0.1:5432/test";
  const { mayRaiseAgain, pushTokenAlert, PUSH_TOKEN_ALERT_EVERY_MS } =
    await import("../../src/lib/alerts/push-token-refused");
  let n = 0;
  const check = async (name: string, fn: () => Promise<void>) => {
    resetOrgTokenHealthCache();
    calls = 0;
    await fn();
    n++;
    console.log(`  ✓ ${name}`);
  };
  console.log("github-org-token-health");

  await check("200 -> works, asked with the token as a bearer", async () => {
    const h = await githubOrgTokenWorks({ token: FAKE, fetchImpl: answer(200) });
    assert.equal(h.state, "works");
    assert.equal(seenAuth, `Bearer ${FAKE}`);
    assert.equal(orgTokenHealthWords(h).label, "works");
    assert.ok(!JSON.stringify(h).includes(FAKE), "the health never carries the value");
  });

  await check("401 -> refused (401), with the plain sentence", async () => {
    const h = await githubOrgTokenWorks({
      token: FAKE,
      fetchImpl: answer(401),
      now: Date.UTC(2026, 11, 13, 14, 0),
    });
    assert.equal(h.state, "refused");
    const w = orgTokenHealthWords(h, () => "13 Dec 15:00");
    assert.equal(w.label, "refused (401)");
    assert.equal(
      w.sentence,
      "Coding sessions push with the server's GitHub token. It was refused at 13 Dec 15:00: sessions cannot push until it is replaced.",
    );
  });

  await check("403 -> refused; 500 -> not checked (GitHub having a moment, not dead)", async () => {
    assert.equal(
      (await githubOrgTokenWorks({ token: FAKE, fetchImpl: answer(403) })).state,
      "refused",
    );
    resetOrgTokenHealthCache();
    const h = await githubOrgTokenWorks({ token: FAKE, fetchImpl: answer(500) });
    assert.equal(h.state, "unknown");
    assert.equal(orgTokenHealthWords(h).label, "not checked");
  });

  await check("a network error -> unknown, not dead", async () => {
    const h = await githubOrgTokenWorks({ token: FAKE, fetchImpl: thrower });
    assert.equal(h.state, "unknown");
  });

  await check("unset -> not set, and GitHub is not asked", async () => {
    const h = await githubOrgTokenWorks({ token: null, fetchImpl: answer(200) });
    assert.equal(h.state, "not-set");
    assert.equal(orgTokenHealthWords(h).label, "not set");
    assert.equal(calls, 0);
  });

  await check("cached ten minutes: one call per window, not per request", async () => {
    const t0 = Date.UTC(2026, 11, 13, 12, 0);
    await githubOrgTokenWorks({ token: FAKE, fetchImpl: answer(200), now: t0 });
    await githubOrgTokenWorks({ token: FAKE, fetchImpl: answer(200), now: t0 + 60_000 });
    assert.equal(calls, 1);
    await githubOrgTokenWorks({
      token: FAKE,
      fetchImpl: answer(200),
      now: t0 + ORG_TOKEN_CHECK_TTL_MS,
    });
    assert.equal(calls, 2);
  });

  await check("the refused-token alert: registered, at most once an hour", async () => {
    assert.ok("push_token_refused" in ALERT_TYPES);
    const now = Date.UTC(2026, 11, 13, 12, 0);
    assert.ok(mayRaiseAgain(null, now));
    assert.ok(!mayRaiseAgain(new Date(now - 30 * 60_000), now));
    assert.ok(mayRaiseAgain(new Date(now - PUSH_TOKEN_ALERT_EVERY_MS), now));
    const row = pushTokenAlert("u1", { projectKey: "nerd" });
    assert.equal(row.type, "push_token_refused");
    assert.equal(row.title, "GitHub refused the push token");
  });

  console.log(`\n${n} checks passed`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
