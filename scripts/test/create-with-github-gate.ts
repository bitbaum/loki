/**
 * Who may make Loki create a GitHub repository (lib/repo-create-gate.ts).
 *
 * POST /api/projects/create-with-github, the real route with session, users,
 * the rate limit and GitHub as recorded seams:
 * - signed out, or a session opened with an agent token: 401, nothing made;
 * - a signed-in account that is not the operator: 403 with the one sentence;
 * - the operator: a repository is made; past the hourly limit: 429, none made.
 * The kickoff provision step: a NEW repository is never made with the org
 * token for a non-operator, and is rate-limited too. Plus the DB-backed limit
 * itself and the page's operator-only layout.
 *
 * Run: npx tsx scripts/test/create-with-github-gate.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";
import { fakeDbState, installFakeDb } from "./lib/fake-db";

process.env.DATABASE_URL ??= "postgres://test:test@127.0.0.1:1/test";
delete process.env.DATABASE_POOL_URL;

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

const state = {
  person: null as string | null,
  operator: false,
  allowed: true,
  rateKeys: [] as string[],
  provisioned: [] as string[],
};
const mocks: Record<string, string> = {
  "@/lib/session": "export async function getPersonSessionUserId() { return state.person; }",
  "@/db/queries/users": "export async function isSiteOperator(id) { return state.operator; }",
  "@/db/queries/action-rate-limits":
    "export async function hitActionRateLimit(key) { state.rateKeys.push(key); return state.allowed; }",
  "@/lib/github-org-token":
    "export async function getRepoWriteToken() { return { token: 'tok', source: 'org' }; }",
  "@/lib/kickoff/steps": "export const NO_PLACE_FOR_CODE = 'no place';",
  "@/lib/execution-access": "export async function isFleetInfrastructureAllowed() { return true; }",
  "@/db/queries/user-projects":
    "export async function getUserProjectByEntityId() { return null; } export async function updateUserProject() {}",
  "@/db/schema/user-projects": "export const CODE_CUSTODY = { LOKI: 'loki', OWN: 'own' };",
  "@/db/queries/projects":
    "export async function createProject(u, d) { return { id: 'p1', name: d.name }; }",
  "@/lib/github-provision": `export async function provisionGithubRepo(token, o) {
      state.provisioned.push(o.name);
      return { ok: true, templateSeeded: false, repo: { name: o.name, full_name: 'org/' + o.name,
        html_url: 'https://github.com/org/' + o.name, ssh_url: 'git@github.com:org/x.git',
        clone_url: 'https://github.com/org/x.git', private: true } };
    }`,
  "@/lib/project-templates":
    "export const TEMPLATES = { bare: { firstTask: 'Start {name}' } }; export function renderTemplate(t) { return t; }",
  "@/lib/rag/reindex-project-profile":
    "export function scheduleProjectProfileReindexByEntityId() {}",
};

console.log("create-with-github-gate:");

async function main() {
  const bundled = await build({
    entryPoints: ["src/app/api/projects/create-with-github/route.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            mocks[args.path] ? { path: args.path, namespace: "mock" } : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (args) => ({
            contents: mocks[args.path],
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as { POST: (req: Request) => Promise<Response> } };
  vm.runInNewContext(bundled.outputFiles[0].text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
    state,
    console,
    process,
    Request,
    Response,
    Headers,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
  });
  const create = () =>
    mod.exports.POST(
      new Request("http://localhost/api/projects/create-with-github", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "fresh-idea" }),
      }),
    );
  const reset = (over: Partial<typeof state>) => {
    Object.assign(
      state,
      { person: null, operator: false, allowed: true, rateKeys: [], provisioned: [] },
      over,
    );
  };

  await check("signed out, or a token-opened session (no person): 401, nothing made", async () => {
    reset({ person: null });
    const res = await create();
    assert.equal(res.status, 401);
    assert.equal(state.provisioned.length, 0);
    assert.equal(state.rateKeys.length, 0);
  });

  await check(
    "a signed-in account that is not the operator: 403, one plain sentence, nothing made",
    async () => {
      reset({ person: "u-tenant", operator: false });
      const res = await create();
      assert.equal(res.status, 403);
      const { OPERATOR_ONLY_MESSAGE } = await import("@/lib/repo-create-gate");
      assert.equal((await res.json()).error, OPERATOR_ONLY_MESSAGE);
      assert.equal(state.provisioned.length, 0);
    },
  );

  await check(
    "the operator: the repository is made, counted against the hourly limit",
    async () => {
      reset({ person: "u-op", operator: true });
      const res = await create();
      assert.equal(res.status, 200, await res.clone().text());
      assert.equal(state.provisioned.join(), "fresh-idea");
      assert.equal(state.rateKeys.join(), "repo-create:u-op");
    },
  );

  await check("the operator past the limit: 429, nothing made", async () => {
    reset({ person: "u-op", operator: true, allowed: false });
    const res = await create();
    assert.equal(res.status, 429);
    assert.equal(state.provisioned.length, 0);
  });

  await check("the route reads a PERSON's session (ck_ tokens and token sessions refused)", () => {
    const src = readFileSync("src/app/api/projects/create-with-github/route.ts", "utf8");
    assert.match(src, /await getPersonSessionUserId\(\)/);
    assert.doesNotMatch(src, /getApiUserId|getSessionUserId\(/);
  });

  // ── The DB-backed limit ────────────────────────────────────────────────
  const { db } = await import("@/db");
  const { hitActionRateLimit, actionWindowStart } = await import("@/db/queries/action-rate-limits");
  await check("the limit counts in the database: within, then over", async () => {
    let s = fakeDbState({ insertRows: [{ hits: 10 }] });
    installFakeDb(db, s);
    assert.equal(await hitActionRateLimit("repo-create:u", 10, 3600_000), true);
    assert.ok(s.calls.some((c) => c.op === "insert" && c.table === "action_rate_limits"));
    s = fakeDbState({ insertRows: [{ hits: 11 }] });
    installFakeDb(db, s);
    assert.equal(await hitActionRateLimit("repo-create:u", 10, 3600_000), false);
    assert.equal(
      actionWindowStart(new Date("2026-12-06T10:42:00Z"), 3600_000).toISOString(),
      "2026-12-06T10:00:00.000Z",
    );
  });

  // ── The kickoff provision step ────────────────────────────────────────
  await check(
    "kickoff provision: a NEW repo never gets the org token by 'Loki keeps it'; rate-limited",
    () => {
      const src = readFileSync("src/lib/kickoff/steps.ts", "utf8");
      assert.match(src, /lokiKept: lokiKeepsRepo\(gitUrlBefore, upBefore\)/);
      const limit = src.indexOf("hitActionRateLimit(repoCreateKey(userId)");
      const create = src.indexOf("await provisionGithubRepo(token");
      assert.ok(limit > 0 && limit < create, "the limit is checked before the repository is made");
    },
  );

  await check("org token: a non-operator gets it only for a repo Loki already keeps", async () => {
    const { mayUseOrgToken, lokiKeepsRepo } = await import("@/lib/github-org-token");
    // What provisionStep now passes for a project with no repository yet.
    const newRepoScope = { lokiKept: false };
    assert.equal(mayUseOrgToken(false, newRepoScope), false, "tenant: own GitHub or nothing");
    assert.equal(mayUseOrgToken(true, newRepoScope), true, "operator: entitled");
    const kept = {
      lokiKept: lokiKeepsRepo("https://github.com/org/x", {
        gitUrl: "https://github.com/org/x",
        codeCustody: "loki",
      }),
    };
    assert.equal(mayUseOrgToken(false, kept), true, "acting on a repo Loki keeps is unchanged");
  });

  await check("the page: anyone but the operator sees the one sentence", () => {
    const src = readFileSync("src/app/(app)/control/new-from-scratch/layout.tsx", "utf8");
    assert.match(src, /isSiteOperator\(userId\)/);
    assert.match(src, /\{OPERATOR_ONLY_MESSAGE\}/);
  });

  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
