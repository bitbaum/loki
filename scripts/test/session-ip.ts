/**
 * Every AccountKit session row carries the client's address
 * (src/lib/auth/shared/session-ip-plugin.ts), even with better-auth's own IP
 * tracking off as AccountKit sets it; the address is the hop the proxy wrote,
 * not the caller-chosen leftmost entry. The shell's audit rows already carry
 * it on every write (shell_audit_events.ip). Plus the demo tenant's effect
 * guards on dispatch and repository creation (config/demo.ts is read-only).
 *
 * Run: npx tsx scripts/test/session-ip.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { lokiSessionIp, sessionClientIp } from "@/lib/auth/shared/session-ip-plugin";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}
const BASE = "http://localhost:3000";

console.log("session-ip:");

async function main() {
  await check("the proxy's hop, not the caller's", () => {
    const h = new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.9" });
    assert.equal(sessionClientIp({ headers: h }), "203.0.113.9");
    assert.equal(sessionClientIp({ headers: new Headers() }), null);
    assert.equal(sessionClientIp(null), null);
  });

  await check("a new session row records the address, with IP tracking off", async () => {
    const store: Record<string, Record<string, unknown>[]> = {
      user: [],
      session: [],
      account: [],
      verification: [],
    };
    const auth = betterAuth({
      baseURL: BASE,
      secret: "test-secret-test-secret-test-secret-0123",
      database: memoryAdapter(store),
      rateLimit: { enabled: false },
      advanced: { ipAddress: { disableIpTracking: true } },
      emailAndPassword: { enabled: true, autoSignIn: true },
      plugins: [lokiSessionIp()],
    });
    const res = await auth.handler(
      new Request(`${BASE}/api/auth/sign-up/email`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: BASE,
          "x-forwarded-for": "198.51.100.4",
        },
        body: JSON.stringify({
          email: "ip@example.com",
          password: "correct horse battery",
          name: "Ip",
        }),
      }),
    );
    assert.equal(res.status, 200);
    assert.equal(store.session.length, 1);
    assert.equal(store.session[0].ipAddress, "198.51.100.4");
  });

  await check("the runtime mounts it", () => {
    assert.match(readFileSync("src/lib/auth/shared/runtime.ts", "utf8"), /lokiSessionIp\(\)/);
  });

  await check("every shell audit write carries the request's address", () => {
    for (const f of [
      "src/app/api/shell/open/route.ts",
      "src/app/api/shell/close/route.ts",
      "src/app/api/shell/unlock/route.ts",
      "src/lib/shell-access.ts",
    ]) {
      const src = readFileSync(f, "utf8");
      const writes = src.match(/recordShellAudit\(\{[\s\S]*?\}\);/g) ?? [];
      assert.ok(writes.length > 0, f);
      for (const w of writes)
        assert.match(w, /requestOrigin\(req\)|\.\.\.origin/, `${f}: ${w.slice(0, 60)}`);
    }
  });

  await check("demo: no dispatch and no new repository, whatever route led there", () => {
    const inject = readFileSync("src/lib/inject-core.ts", "utf8");
    assert.match(
      inject,
      /export async function injectPrompt[^{]*\{\s*\/\/[^\n]*\n[^\n]*\n\s*if \(await isDemoUserId\(userId\)\)/,
    );
    const steps = readFileSync("src/lib/kickoff/steps.ts", "utf8");
    assert.match(steps, /if \(!operator \|\| \(await isDemoUserId\(userId\)\)\)/);
  });

  console.log(`\nsession-ip: ${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
