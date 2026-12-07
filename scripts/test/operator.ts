/**
 * One operator, pinned to an id in config (src/lib/auth/operator.ts) — Skif M1.
 *
 * - unset or empty ⇒ nobody, the would-be operator included (fail closed);
 * - LOKI_OPERATOR_USER_ID, else LOKI_OPS_USER_ID; when both are set and
 *   disagree, nobody;
 * - case and surrounding space do not matter; a null id is never the operator;
 * - every former `users.is_default` power now asks the id: the fleet
 *   predicate, cloud building, the cloud scope, the env PIN, isSiteOperator;
 * - and the ratchet: no file under src/ reads `.isDefault` except the few
 *   that treat it as data (which row /setup made), listed below with why.
 *
 * Run: npx tsx scripts/test/operator.ts
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";

const G = "0b3c3a52-9a7e-4a0e-9c55-1d8f2f1a0001";
const OTHER = "6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b";

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("operator:");

async function main() {
  const op = await import("@/lib/auth/operator");
  const env = (over: Record<string, string>) => over as unknown as NodeJS.ProcessEnv;

  await check("unset or empty: nobody is the operator", () => {
    for (const e of [
      env({}),
      env({ LOKI_OPERATOR_USER_ID: "" }),
      env({ LOKI_OPERATOR_USER_ID: "  " }),
    ]) {
      assert.equal(op.configuredOperatorUserId(e), "");
      assert.equal(op.isOperatorId(G, e), false);
      assert.equal(op.isOperatorId("", e), false);
    }
  });

  await check("the configured id, and only it", () => {
    const e = env({ LOKI_OPERATOR_USER_ID: G });
    assert.equal(op.isOperatorId(G, e), true);
    assert.equal(op.isOperatorId(` ${G.toUpperCase()} `, e), true);
    assert.equal(op.isOperatorId(OTHER, e), false);
    assert.equal(op.isOperatorId(null, e), false);
    assert.equal(op.isOperatorId(undefined, e), false);
    assert.equal(op.isOperatorUser({ id: G }, e), true);
    assert.equal(op.isOperatorUser(null, e), false);
  });

  await check("the ops page's id is the fallback; a disagreement is nobody", () => {
    assert.equal(op.isOperatorId(G, env({ LOKI_OPS_USER_ID: G })), true);
    assert.equal(op.isOperatorId(G, env({ APP_OPERATOR_USER_ID: G })), true);
    assert.equal(
      op.isOperatorId(G, env({ LOKI_OPERATOR_USER_ID: G, LOKI_OPS_USER_ID: G.toUpperCase() })),
      true,
    );
    const split = env({ LOKI_OPERATOR_USER_ID: G, LOKI_OPS_USER_ID: OTHER });
    assert.equal(op.isOperatorId(G, split), false);
    assert.equal(op.isOperatorId(OTHER, split), false);
  });

  // The powers that used to read users.is_default, through the process env.
  process.env.LOKI_OPERATOR_USER_ID = G;
  const { isCloudBuilderAllowed, isFleetInfrastructureAllowed } =
    await import("@/lib/execution-access");
  const { cloudBuilderScope } = await import("@/lib/cloud-builder-scope");
  const { effectivePinHash } = await import("@/lib/private-zone-pin");
  const { isSiteOperator } = await import("@/db/queries/users");
  const { configuredOpsUserId } = await import("@/lib/ops-auth");

  await check("a row flagged is_default holds no power by the flag", async () => {
    const flagged = { id: OTHER, isDefault: true, privateBuilder: false } as const;
    assert.equal(isCloudBuilderAllowed(flagged), false);
    assert.equal(cloudBuilderScope(flagged), "none");
    assert.equal(effectivePinHash({ id: OTHER, hash: null }, "scrypt$env"), null);
    assert.equal(await isFleetInfrastructureAllowed(OTHER), false);
    assert.equal(await isSiteOperator(OTHER), false);
  });

  await check("the operator's id holds them", async () => {
    assert.equal(isCloudBuilderAllowed({ id: G }), true);
    assert.equal(cloudBuilderScope({ id: G }), "fleet");
    assert.equal(effectivePinHash({ id: G, hash: null }, "scrypt$env"), "scrypt$env");
    assert.equal(await isFleetInfrastructureAllowed(G), true);
    assert.equal(await isSiteOperator(G), true);
    assert.equal(configuredOpsUserId(), G, "the ops page asks the same id");
  });

  await check("unset on the box: the operator's own powers switch off too", async () => {
    delete process.env.LOKI_OPERATOR_USER_ID;
    delete process.env.LOKI_OPS_USER_ID;
    assert.equal(await isFleetInfrastructureAllowed(G), false);
    assert.equal(await isSiteOperator(G), false);
    assert.equal(isCloudBuilderAllowed({ id: G }), false);
    assert.equal(configuredOpsUserId(), "");
  });

  // ── The ratchet ────────────────────────────────────────────────────────
  // `.isDefault` is data, never a permission. These files may read it, each
  // for a reason that is not "may this account do X".
  const ALLOWED: Record<string, string> = {
    "src/db/schema/users.ts": "the column itself",
    "src/db/queries/users.ts": "getDefaultUser (landing hero) and createInitialUser",
    "src/lib/user-client-view.ts": "strips the column from what a client sees",
    "src/app/api/me/route.ts": "the seeded default row cannot be deleted (it owns shared fixtures)",
    "src/app/u/[username]/page.tsx": "the instance's own Thoughts on its own public profile",
  };
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(name)) {
        const rel = full.replace(/\\/g, "/");
        if (rel in ALLOWED) continue;
        if (
          /\.isDefault\b|\bisDefault:\s*(users\.|true)|users\.isDefault/.test(
            readFileSync(full, "utf8"),
          )
        )
          offenders.push(rel);
      }
    }
  };
  walk("src");
  await check("no permission reads users.is_default (src/, outside the data allowlist)", () => {
    assert.deepEqual(
      offenders,
      [],
      `ask isOperator (src/lib/auth/operator.ts) instead of users.is_default in: ${offenders.join(", ")}`,
    );
  });

  console.log(`\noperator: ${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
