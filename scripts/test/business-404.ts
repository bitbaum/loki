/**
 * R16, R16.2: a signed-out visitor finds nothing at Business, and the metrics
 * export is reached by its token. Asked of the real gate: the proxy's own
 * pattern, then its answer.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { UNKNOWN_ADDRESS_HEADER } from "../../src/config/app-addresses";
import { requireAdminMetricsAuth } from "../../src/lib/admin-metrics/auth";
import { proxyAnswer } from "../../src/lib/auth/proxy-answer";

const SITE = "https://loki.example";
const pattern = readFileSync("src/proxy.ts", "utf8").match(/"(\/\(\(\?!(?:[^"\\]|\\.)*)"/)![1]!;
const matcher = new RegExp(`^${pattern.replace(/\\\\/g, "\\")}$`);
const request = (path: string, headers: Record<string, string> = {}) =>
  new NextRequest(new URL(path, SITE), { headers });

async function main() {
  for (const path of ["/admin", "/admin/money", "/admin/people", "/admin/presentations/x"]) {
    for (const headers of [{}, { authorization: "Bearer ck_x" }] as Record<string, string>[]) {
      assert.ok(matcher.test(path), `${path} goes through the gate`);
      const answer = await proxyAnswer(null, request(path, headers), SITE);
      assert.equal(answer.headers.get("location"), null, `${path}: no way to sign in is shown`);
      assert.equal(
        answer.headers.get(`x-middleware-request-${UNKNOWN_ADDRESS_HEADER}`),
        "1",
        `${path}: sent on as an address of nothing`,
      );
    }
  }
  for (const path of [
    "/api/admin",
    "/api/admin/plans",
    "/api/admin/switches",
    "/api/admin/business-model",
    "/api/admin/metrics/x",
  ]) {
    assert.ok(matcher.test(path), `${path} goes through the gate`);
    assert.equal((await proxyAnswer(null, request(path), SITE)).status, 404, path);
  }
  // Another page is still sent to sign in.
  const other = await proxyAnswer(null, request("/projects"), SITE);
  assert.match(other.headers.get("location") ?? "", /\/sign-in/);

  // The export: exactly that path is outside the gate, and its own check answers.
  assert.equal(matcher.test("/api/admin/metrics"), false);
  assert.ok(matcher.test("/api/admin/metricsx"));
  process.env.ADMIN_METRICS_TOKEN = "a-test-token";
  const ask = (authorization?: string) =>
    requireAdminMetricsAuth(request("/api/admin/metrics", authorization ? { authorization } : {}));
  assert.equal(ask()?.status, 404);
  assert.equal(ask("Bearer wrong")?.status, 404);
  assert.equal(ask("Bearer a-test-token"), null, "the token opens it");
  delete process.env.ADMIN_METRICS_TOKEN;
  assert.equal(ask("Bearer a-test-token")?.status, 404, "no token set: closed");
  console.log("business-404: ok");
}
void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
