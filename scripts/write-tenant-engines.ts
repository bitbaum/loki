/**
 * Write each private builder's engine keys into its unit env file.
 *
 * Runs ON the box as root (reconcile-tenants.sh, every minute), with the
 * database and BYOK_SEAL_SECRET from the app's env — the two things a tenant
 * unit never holds. For every account with users.private_builder it opens
 * the keys that account marked "also for building" (user_model_keys
 * .for_building, Settings → Your engine) and writes them as the agent CLIs'
 * own variables (config/build-engines.ts) to /etc/loki/runners/<short>.env,
 * root-owned, mode 0600, which systemd reads into that tenant's unit and
 * the agent environment allowlist lets through (agent-env.ts). Nothing else
 * goes into that file. Prints the short id of every tenant whose file
 * changed, one per line, so the caller can drain-restart just those units.
 *
 *   tsx scripts/write-tenant-engines.ts [--dir /etc/loki/runners]
 */
import fs from "fs";
import path from "path";
import { db } from "@/db";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";
import { getOwnModelKey, listBuildEngineKeys } from "@/db/queries/user-model-keys";
import { PLAN_VENDOR_ID } from "@/config/model-vendors";
import { tenantShortId } from "@/lib/agent-execution/box-workspace-path";
import { renderEnvFile } from "@/lib/tenant-engines-env";
import { resolveRunEngine } from "@/lib/build-engine/resolve";
import { LOKI_BUILD_ENGINE_KEY_VAR } from "@/config/welcome-changes";
import { readFreeBuildEngine } from "@/lib/build-engine/free-engine";
import { freeBuildPass } from "@/lib/build-engine/free-gateway";
import { unitEngineEnv } from "@/lib/build-engine/unit-env";

function readArgs(argv: string[]): { dir: string } {
  const i = argv.indexOf("--dir");
  return { dir: i >= 0 && argv[i + 1] ? argv[i + 1] : "/etc/loki/runners" };
}

async function main(): Promise<void> {
  const { dir } = readArgs(process.argv.slice(2));
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tenants = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.privateBuilder, true));
  // Loki's own paid key: only the operator's runs get it. Anyone else on
  // Loki's offer builds on their capped plan key, or on free models through
  // Loki, with no key at all (lib/build-engine/unit-env.ts).
  const lokiKey = process.env[LOKI_BUILD_ENGINE_KEY_VAR]?.trim() || null;
  const free = await readFreeBuildEngine();
  if (free.state === "none") console.error(`[tenant-engines] no welcome builds: ${free.why}`);
  for (const t of tenants) {
    const short = tenantShortId(t.id);
    const file = path.join(dir, `${short}.env`);
    const prev = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    const engine = await resolveRunEngine(t.id, new Date(), { free: async () => free });
    const fellBack = "fellBackToOwn" in engine && engine.fellBackToOwn;
    // Refused now, for the next build. A unit that holds the pass keeps it: the
    // one under way may be the last it was allowed, the pass opens nothing once
    // that build is over, and taking it away would restart the builder.
    const pass = freeBuildPass(t.id);
    if (!engine.ok && pass && prev?.includes(pass)) continue;
    const planKey =
      engine.choice === "loki"
        ? ((await getOwnModelKey(t.id, PLAN_VENDOR_ID).catch(() => null))?.apiKey ?? null)
        : null;
    const keys =
      engine.choice === "own" || fellBack
        ? await listBuildEngineKeys(t.id)
        : Object.entries(
            unitEngineEnv({ userId: t.id, engine: engine.engine, planKey, lokiKey, free }),
          ).map(([env, value]) => ({ env, value }));
    const next = renderEnvFile(keys);
    if (prev === next) continue;
    fs.writeFileSync(`${file}.tmp`, next, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
    fs.chmodSync(file, 0o600);
    console.log(short);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error("[tenant-engines] failed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
