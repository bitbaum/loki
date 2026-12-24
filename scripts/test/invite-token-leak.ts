/**
 * An invite link's token does not leak (Skif DLE-24 S8): it leaves the address
 * bar once the cookie holds it, no page reached from /invite learns the URL
 * (Referrer-Policy: no-referrer), and the logs that record a URL (debug_logs'
 * onRequestError, Sentry) keep only its first four characters.
 * Run: npx tsx scripts/test/invite-token-leak.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { redactInviteTokens, redactInviteTokensDeep } from "@/lib/auth/invite-token-redact";

let passed = 0;
function check(label: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`  ✓ ${label}`);
}

const TOKEN = "Abcd" + "x".repeat(39); // 43 chars, the shape newInviteToken makes
const read = (p: string) => readFileSync(p, "utf8");

check("paths: every invite route keeps four characters of the token", () => {
  for (const prefix of [
    "/invite/",
    "/invite/project/",
    "/api/invitations/",
    "/api/invitations/project/",
    "/invite/machine/",
    "/api/invitations/machine/",
  ]) {
    const out = redactInviteTokens(`GET ${prefix}${TOKEN}/accept?x=1`);
    assert.equal(out, `GET ${prefix}Abcd[redacted]/accept?x=1`, prefix);
    assert.ok(!out.includes(TOKEN));
  }
});

check("paths: the named routes and other pages are left alone", () => {
  for (const p of ["/invite/confirm-email", "/api/invitations/rebind", "/invite", "/sign-in"])
    assert.equal(redactInviteTokens(p), p);
});

check("events: a Sentry-shaped event is redacted everywhere, others untouched", () => {
  const event = {
    transaction: `/invite/${TOKEN}`,
    request: { url: `https://loki.example/api/invitations/${TOKEN}` },
    breadcrumbs: [{ data: { url: `/invite/${TOKEN}` } }],
  };
  const out = redactInviteTokensDeep(event);
  assert.ok(!JSON.stringify(out).includes(TOKEN));
  assert.equal(out.transaction, "/invite/Abcd[redacted]");
  const plain = { request: { url: "/dashboard" } };
  assert.equal(redactInviteTokensDeep(plain), plain, "no copy when nothing to redact");
});

check("headers: /invite gets no-referrer, after the catch-all so it wins", () => {
  const src = read("next.config.ts");
  const all = src.indexOf('{ source: "/(.*)", headers: securityHeaders }');
  const invite = src.indexOf('["/invite", "/invite/:path*"]');
  assert.ok(all > 0 && invite > all, "invite header listed after the catch-all");
  assert.match(src.slice(invite, invite + 300), /"Referrer-Policy", value: "no-referrer"/);
});

check("address bar: the flow drops the token once the cookie is set", () => {
  const flow = read("src/app/invite/invite-flow.tsx");
  assert.match(flow, /window\.history\.replaceState\(null, "", INVITE_CLEAN_PATH\)/);
  assert.match(flow, /INVITE_CLEAN_PATH = "\/invite"/);
  // A reload at /invite carries on from the cookie.
  assert.match(read("src/app/invite/page.tsx"), /INVITE_COOKIE/);
});

check("logs: onRequestError and every Sentry init redact", () => {
  assert.match(read("src/instrumentation.ts"), /path: redactInviteTokens\(/);
  for (const p of [
    "sentry.server.config.ts",
    "sentry.edge.config.ts",
    "src/instrumentation-client.ts",
  ]) {
    const s = read(p);
    for (const hook of ["beforeSend", "beforeSendTransaction", "beforeBreadcrumb"])
      assert.match(s, new RegExp(`${hook}: \\(\\w+\\) => redactInviteTokensDeep`), `${p} ${hook}`);
  }
});

console.log(`\ninvite-token-leak: ${passed} passed`);
