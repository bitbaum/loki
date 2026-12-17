/**
 * A stale or expired session cookie sends a page to sign-in, never to a 500
 * (src/lib/auth/proxy-answer.ts).
 *
 * 13 Dec, prod: one browser with a stale session cookie got a bare 500 on
 * GET /projects and /projects/<id> ("TypeError: immutable"), while an
 * anonymous request to the same page got its 302. Reading the session in the
 * proxy cleared the stale cookie (better-auth's deleteSessionCookie, written
 * through cookies().set()), and Next then copies that Set-Cookie onto the
 * proxy's answer with `response.headers.set('set-cookie', …)`
 * (next/dist/server/web/adapter.js). The answer was Response.redirect(),
 * whose headers are immutable, so the copy threw.
 *
 * Each case below gets the proxy's answer for a fake session result, then
 * does what Next's adapter does with the cookies written meanwhile, and
 * checks what the browser would receive. Pure: no database, no server.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Session } from "next-auth";
import { NextRequest } from "next/server";
import { proxyAnswer } from "../../src/lib/auth/proxy-answer";
import { authConfig } from "../../src/auth.config";

const SITE = "https://loki.example";
// What better-auth writes when the cookie names a session that is gone. Only
// the shape matters here; no real cookie or token is used.
const CLEARED = "loki.session_token=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax";
const REFRESHED = "loki.session_token=refreshed-fake; Max-Age=604800; Path=/; HttpOnly";

function request(path: string, cookie: string | null, method = "GET") {
  const headers = new Headers({ "x-forwarded-host": "loki.example", "x-forwarded-proto": "https" });
  if (cookie) headers.set("cookie", cookie);
  return new NextRequest(new URL(path, SITE), { method, headers });
}

/** Next's adapter, step for step: the cookies the proxy wrote go onto its answer. */
function asNextSendsIt(response: Response, written: string | null): Response {
  if (written) response.headers.set("set-cookie", written);
  return response;
}

function person(onboarded: boolean): Session {
  return {
    user: { id: "u1", email: "a@example.com", onboardingComplete: onboarded },
    expires: new Date(Date.now() + 86_400_000).toISOString(),
  } as unknown as Session;
}

function signInTarget(response: Response): URL {
  const location = response.headers.get("location");
  assert.ok(location, "a redirect names where it goes");
  return new URL(location);
}

async function main() {
  // ── the fault, as it was: a Response.redirect() refuses the Set-Cookie ─────
  assert.throws(
    () => Response.redirect(`${SITE}/sign-in`).headers.set("set-cookie", CLEARED),
    TypeError,
    "the 13 Dec failure is real in this runtime: Response.redirect headers are immutable",
  );

  // ── a stale cookie on protected pages: sign-in, with the cookie cleared ───
  for (const path of [
    "/projects",
    "/projects/5c0ea00f-d098-49a0-aae5-c83b8f4be79c",
    "/settings",
    "/terminal",
    "/projects?tab=feedback",
  ]) {
    const answer = await proxyAnswer(null, request(path, "loki.session_token=stale-fake"), SITE);
    let sent: Response | undefined;
    assert.doesNotThrow(() => {
      sent = asNextSendsIt(answer, CLEARED);
    }, `${path}: the cleared cookie can be written onto the refusal`);
    assert.equal(sent!.status, 302, `${path}: a stale cookie is a redirect, not a 500`);
    const to = signInTarget(sent!);
    assert.equal(to.pathname, "/sign-in", `${path}: to sign-in`);
    const { pathname, search } = new URL(path, SITE);
    assert.equal(to.searchParams.get("callbackUrl"), pathname + search, `${path}: and back`);
    assert.match(sent!.headers.get("set-cookie") ?? "", /Max-Age=0/, `${path}: cookie cleared`);
  }

  // ── anonymous: no cookie, nothing cleared, the same 302 as before ────────
  {
    const sent = asNextSendsIt(await proxyAnswer(null, request("/projects", null), SITE), null);
    assert.equal(sent.status, 302);
    assert.equal(signInTarget(sent).pathname, "/sign-in");
    assert.equal(sent.headers.get("set-cookie"), null, "nothing set for an anonymous visitor");
  }

  // ── a valid session goes through, and a refreshed cookie still reaches the browser
  for (const path of ["/projects", "/projects/5c0ea00f-d098-49a0-aae5-c83b8f4be79c", "/"]) {
    const answer = await proxyAnswer(person(true), request(path, "loki.session_token=ok"), SITE);
    assert.equal(answer.headers.get("x-middleware-next"), "1", `${path}: the page renders`);
    const sent = asNextSendsIt(answer, REFRESHED);
    assert.match(sent.headers.get("set-cookie") ?? "", /refreshed-fake/, `${path}: refresh lands`);
  }

  // ── signed in, not onboarded, cookie refreshed: the onboarding redirect also takes it
  {
    const answer = await proxyAnswer(person(false), request("/projects", "c=1"), SITE);
    const sent = asNextSendsIt(answer, REFRESHED);
    assert.equal(sent.status, 302);
    assert.equal(signInTarget(sent).pathname, "/onboarding");
    assert.match(sent.headers.get("set-cookie") ?? "", /refreshed-fake/);
  }

  // ── an API call with a stale cookie: the JSON 401, cookie cleared ─────────
  {
    const answer = await proxyAnswer(null, request("/api/user-projects", "c=stale"), SITE);
    const sent = asNextSendsIt(answer, CLEARED);
    assert.equal(sent.status, 401);
    assert.deepEqual(await sent.json(), { error: "Unauthorized" }, "the body survives the copy");
    assert.match(sent.headers.get("set-cookie") ?? "", /Max-Age=0/);
  }

  // ── the Auth.js path (AUTH_RUNTIME unset) reads the same authorized() ─────
  // Auth.js copies the answer into a new Response and appends its own cookies.
  {
    type Args = Parameters<typeof authConfig.callbacks.authorized>[0];
    const verdict = await authConfig.callbacks.authorized({
      auth: null,
      request: request("/projects/abc", null),
    } as unknown as Args);
    assert.ok(verdict instanceof Response, "a refusal is a Response");
    assert.equal(verdict.status, 302, "still a 302, as Response.redirect made it");
    const copied = new Response(verdict.body, verdict);
    copied.headers.append("set-cookie", CLEARED);
    assert.equal(
      new URL(copied.headers.get("location")!).searchParams.get("callbackUrl"),
      "/projects/abc",
    );
  }

  // ── no immutable redirect left where the proxy answers ───────────────────
  for (const file of ["src/proxy.ts", "src/auth.config.ts", "src/lib/auth/proxy-answer.ts"]) {
    const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.doesNotMatch(code, /(?<!Next)Response\.redirect\(/, `${file}: no Response.redirect()`);
  }

  // ── pages and layouts never write or clear cookies (render cannot) ───────
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/^(page|layout)\.tsx?$/.test(name)) {
        const code = readFileSync(full, "utf8");
        if (/cookies\(\)\)?\s*\.(set|delete)\(/.test(code)) offenders.push(full);
      }
    }
  };
  walk("src/app");
  assert.deepEqual(offenders, [], "a page or layout writes cookies");

  console.log("stale-session-proxy: stale cookie → sign-in with cookie cleared, never 500 ✓");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
