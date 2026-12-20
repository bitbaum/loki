/**
 * The kickoff's provision step makes a NEW repository in the fleet's
 * organisation for the operator only, whichever token would make it
 * (lib/repo-create-gate.ts). The real provisionStep, bundled with every
 * `@/` import as a recorded seam (lib/repo-create-gate.ts stays real):
 *
 * - a non-operator with no repository is refused (403) with their OWN GitHub
 *   token connected, before any token is looked up, and nothing is created;
 * - the same with only the org token on offer;
 * - the operator's provision creates the repository (and is rate-limited);
 * - a non-operator's ALREADY-linked repository is unaffected: re-seeding a
 *   bare one still works, a provisioned one still answers 409.
 *
 * Run: npx tsx scripts/test/kickoff-repo-create-gate.ts
 */
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";
import { z } from "zod";
import { readFileSync } from "node:fs";

let passed = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  await fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

type Calls = Record<string, unknown[][]>;
const state = {
  operator: false,
  project: { id: "p1", name: "Fresh Idea", gitUrl: null as string | null },
  write: { token: "user-own-token", source: "user" } as { token: string; source: string } | null,
  calls: {} as Calls,
  record(name: string, args: unknown[]) {
    (this.calls[name] ??= []).push(args);
  },
};

/** What the seams answer. Anything not named is an async no-op. */
const impl: Record<string, (...args: unknown[]) => unknown> = {
  getProjectCore: async () => state.project,
  getUserProjectByEntityId: async () => null,
  isSiteOperator: async () => state.operator,
  getRepoWriteToken: async () => state.write,
  lokiKeepsCode: () => true,
  hitActionRateLimit: async () => true,
  provisionGithubRepo: async () => ({ ok: false, status: 500, error: "stop here", detail: "" }),
  isNameTakenRefusal: () => false,
  parseGithubRepoUrl: (u: unknown) => {
    const m = /github\.com\/([^/]+)\/([^/]+)/.exec(String(u));
    return m ? { owner: m[1], repo: m[2] } : null;
  },
  repoHasStarterFiles: async () => false,
  seedTemplate: async () => true,
  repoSlug: (n: unknown) => String(n).toLowerCase().replace(/\W+/g, "-"),
  planSiteCd: () => ({ ok: false }),
  upsertWidgetToken: async () => null,
  isRepoCopyProject: () => false,
  getBriefKind: async () => null,
  fetchAttributesByEntityIds: async () => new Map(),
  inferProvisionTemplate: () => "bare",
  isFleetInfrastructureAllowed: async () => false,
  getExecutionAccess: async () => null,
  tenantDevRoot: () => "/tmp/x",
  // Used at module load to build the bodies' schemas.
  pastedText: () => z.string(),
};
const constants: Record<string, unknown> = {
  PROVISION_TEMPLATE_IDS: ["bare", "nextjs-tailwind"],
  DEFAULT_PROVISION_TEMPLATE: "bare",
  PROJECT_DISPATCH_KINDS: ["build", "fix"],
  HEALTH_SIGNAL_BASE: [{ key: "uptime" }],
  PROJECT_ATTR: { STACK: "stack" },
  CODE_CUSTODY: { LOKI: "loki", OWN: "own" },
  RUN_ENGINE: {},
};
/** Names steps.ts reaches with `await import(...)`, which the parser below does not see. */
const DYNAMIC: Record<string, string[]> = {
  "@/lib/execution-access": ["isFleetInfrastructureAllowed", "getExecutionAccess"],
  "@/lib/agent-execution/box-workspace-path": ["tenantDevRoot"],
};
const seam = (name: string) => {
  if (name in constants) return constants[name];
  const fn = impl[name] ?? (async () => undefined);
  if (name === "pastedText") return fn;
  return (...args: unknown[]) => {
    state.record(name, args);
    return fn(...args);
  };
};

console.log("kickoff-repo-create-gate:");

async function main() {
  const stepsSource = readFileSync("src/lib/kickoff/steps.ts", "utf8");
  const bundled = await build({
    entryPoints: ["src/lib/kickoff/steps.ts"],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    logLevel: "silent",
    plugins: [
      {
        name: "seams",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (args) =>
            args.path === "@/lib/repo-create-gate"
              ? undefined
              : { path: args.path, namespace: "seam" },
          );
          // Every name steps.ts imports from this module becomes a seam.
          b.onLoad({ filter: /.*/, namespace: "seam" }, (args) => {
            const names = new Set<string>(DYNAMIC[args.path] ?? []);
            const re = /import\s+(?:type\s+)?\{([^}]*)\}\s*from\s*"([^"]+)"/g;
            for (const m of stepsSource.matchAll(re)) {
              if (m[2] !== args.path) continue;
              for (const raw of m[1]!.split(",")) {
                const name = raw
                  .trim()
                  .replace(/^type\s+/, "")
                  .split(/\s+as\s+/)[0]!
                  .trim();
                if (name && !/^type\s/.test(raw.trim())) names.add(name);
              }
            }
            return {
              contents: [...names]
                .map((n) => `export const ${n} = seam(${JSON.stringify(n)});`)
                .join("\n"),
              loader: "js",
            };
          });
        },
      },
    ],
  });
  const mod = { exports: {} as Record<string, unknown> };
  vm.runInNewContext(bundled.outputFiles[0].text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
    seam,
    console,
    process,
    URL,
    setTimeout,
    clearTimeout,
  });
  const provisionStep = mod.exports.provisionStep as (
    userId: string,
    id: string,
    input: { visibility: string; template: string },
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
  const { REPO_CREATE_OPERATOR_ONLY_MESSAGE } = await import("@/lib/repo-create-gate");
  const run = (over: Partial<typeof state>, template = "bare") => {
    Object.assign(state, { calls: {} }, over);
    return provisionStep("u1", "p1", { visibility: "private", template });
  };

  await check(
    "non-operator, own GitHub token connected: refused, no token read, nothing created",
    async () => {
      const res = await run({
        operator: false,
        project: { id: "p1", name: "Fresh Idea", gitUrl: null },
        write: { token: "user-own-token", source: "user" },
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.error, REPO_CREATE_OPERATOR_ONLY_MESSAGE);
      assert.equal(
        state.calls.getRepoWriteToken,
        undefined,
        "refused before any token is looked up",
      );
      assert.equal(state.calls.provisionGithubRepo, undefined);
      assert.equal(state.calls.hitActionRateLimit, undefined);
    },
  );

  await check("non-operator, only the org token on offer: refused the same way", async () => {
    const res = await run({
      operator: false,
      project: { id: "p1", name: "Fresh Idea", gitUrl: null },
      write: { token: "org-token", source: "org" },
    });
    assert.equal(res.status, 403);
    assert.equal(state.calls.provisionGithubRepo, undefined);
  });

  await check(
    "the operator: the repository is created, after the hourly limit is counted",
    async () => {
      await run({
        operator: true,
        project: { id: "p1", name: "Fresh Idea", gitUrl: null },
        write: { token: "org-token", source: "org" },
      });
      assert.equal(state.calls.provisionGithubRepo?.length, 1);
      assert.equal(state.calls.hitActionRateLimit?.length, 1);
      assert.equal(state.calls.provisionGithubRepo![0]![0], "org-token");
    },
  );

  await check(
    "a non-operator's linked bare repository is still re-seeded (no new repository)",
    async () => {
      const res = await run(
        {
          operator: false,
          project: {
            id: "p1",
            name: "Fresh Idea",
            gitUrl: "https://github.com/someone/fresh-idea",
          },
          write: { token: "user-own-token", source: "user" },
        },
        "nextjs-tailwind",
      );
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.reseeded, true);
      assert.equal(state.calls.seedTemplate?.length, 1);
      assert.equal(state.calls.provisionGithubRepo, undefined);
    },
  );

  await check("a non-operator's provisioned project still answers 409, not 403", async () => {
    const res = await run({
      operator: false,
      project: { id: "p1", name: "Fresh Idea", gitUrl: "https://github.com/someone/fresh-idea" },
      write: { token: "user-own-token", source: "user" },
    });
    assert.equal(res.status, 409);
  });

  await check("the card does not promise code it will be refused", async () => {
    // Found walking a new account on 17 Dec: the card said "Loki keeps the
    // code for you", then the repository step failed red on this very gate.
    const card = readFileSync("src/components/projects/ProjectKickoff.tsx", "utf8");
    assert.match(
      card,
      /\[wantRepo, setWantRepo\] = useState\(false\)/,
      "creating a repository requires an explicit choice, even for the operator",
    );
    assert.match(card, /!hasRepo && !mayMakeRepo && \(\s*<p[^>]*data-kickoff-no-repo/);
    assert.match(card, /\{NO_NEW_REPO_YET\}/);
    assert.match(card, /Start with a website preview/);
    const website = readFileSync("src/app/api/projects/from-website/route.ts", "utf8");
    assert.doesNotMatch(website, /startBriefProject|provisionGithubRepo/);
    assert.match(website, /if \(preview\) return NextResponse.json\(preview\)/);
    assert.match(
      card,
      /!hasRepo && mayMakeRepo && !repoOptionsOpen/,
      "the promise is for the operator only",
    );
    const view = readFileSync("src/components/projects/ProjectWorkspaceView.tsx", "utf8");
    assert.match(view, /mayMakeRepo=\{viewerIsSiteOperator\}/, "same rule as the gate");
  });

  console.log(`\n${passed} passed`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
