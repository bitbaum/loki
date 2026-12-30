/**
 * New session's data route exists, authenticates, and reads the machine report.
 * Run: npx tsx scripts/test/launch-options-route.ts
 */
import { readFileSync } from "fs";
import { join } from "path";
import { build } from "esbuild";
import { createRequire } from "node:module";
import vm from "node:vm";

const ROOT = join(import.meta.dirname, "../..");
const route = readFileSync(join(ROOT, "src/app/api/terminal/launch-options/route.ts"), "utf8");
const loader = readFileSync(join(ROOT, "src/lib/agents/launch-machines-load.ts"), "utf8");
const dialog = readFileSync(join(ROOT, "src/components/terminal/TerminalLaunch.tsx"), "utf8");

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}`);
    console.log(`    ${err instanceof Error ? err.message : String(err)}`);
  }
}
function assert(cond: boolean, msg: string) {
  if (!cond) throw new Error(msg);
}

console.log("launch-options-route:");

check("the route authenticates and reads snapshots", () => {
  assert(route.includes("getApiUserId"), "no auth");
  assert(route.includes("loadLaunchMachines"), "does not load the machines");
  assert(loader.includes("getRuntimeSnapshots"), "does not read machine reports");
  assert(loader.includes("providerInventory"), "does not read the AI-tool inventory");
  assert(loader.includes("readAiTools"), "does not read account tool switches");
});

check("the dialog loads that route and the check route from #1886", () => {
  assert(dialog.includes("/api/terminal/launch-options"), "dialog does not fetch launch options");
  assert(dialog.includes("/api/machines/ai-tools/check"), "dialog cannot Check again");
  assert(dialog.includes("/api/machines/ai-tools"), "dialog cannot Turn on");
});

async function bundleRoute(
  entryPoint: string,
  mocks: Record<string, string>,
  globals: object = {},
) {
  const bundle = await build({
    absWorkingDir: ROOT,
    entryPoints: [entryPoint],
    bundle: true,
    write: false,
    platform: "node",
    format: "cjs",
    packages: "external",
    plugins: [
      {
        name: "launch-options-fixtures",
        setup(plugin) {
          plugin.onResolve({ filter: /^@\// }, ({ path }) =>
            mocks[path] ? { path, namespace: "fixture" } : undefined,
          );
          plugin.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
            contents: mocks[path],
            resolveDir: ROOT,
            loader: "js",
          }));
        },
      },
    ],
  });
  const mod = { exports: {} as Record<string, (req: Request) => Promise<Response>> };
  vm.runInNewContext(bundle.outputFiles[0]!.text, {
    module: mod,
    exports: mod.exports,
    require: createRequire(import.meta.url),
    console,
    process: { env: { NODE_ENV: "test" } },
    ...globals,
    URL,
  });
  return mod.exports;
}

async function checkRepoOnly() {
  const mocks: Record<string, string> = {
    "@/lib/session": "export const getApiUserId = async () => 'viewer';",
    "@/db/queries/user-projects": `export const getUserProjects = async () => [
      { name: 'Repository only', gitUrl: 'https://github.com/example/project.git', dirPath: null },
      { name: 'No checkout or repo', gitUrl: null, dirPath: null },
    ];`,
    "@/lib/agents/launch-machines-load": `export const loadLaunchMachines = async () => ({ machines: [
        { id: 'cloud', sessions: [], tools: [{ id: 'cursor', label: 'Cursor', startable: true }] },
      ], snapshots: [] });`,
    "@/lib/session-index-load": "export const loadSessionIndex = async () => [];",
    "@/lib/execution-access":
      "export const projectChannelLock = () => null; export const isFleetInfrastructureAllowed = async () => false;",
  };
  const handlers = await bundleRoute("src/app/api/terminal/launch-options/route.ts", mocks);
  const result = await handlers.GET!(new Request("http://localhost/api/terminal/launch-options"));
  const body = (await result.json()) as {
    projects: Array<{ name: string; dir: string | null }>;
    machines: Array<{ tools: unknown[] }>;
  };
  assert(result.status === 200, "launch options did not succeed");
  assert(body.machines[0]?.tools.length === 0, "Cursor should be absent from launch options");
  assert(body.projects.length === 1, "expected only the repo-backed project");
  assert(
    body.projects[0]?.name === "Repository only" && body.projects[0].dir === null,
    "repo-only project should have no folder",
  );
}

async function checkRepoOnlyServerStart() {
  const calls: string[] = [];
  const handlers = await bundleRoute(
    "src/app/api/agent/launch/route.ts",
    {
      "@/lib/session": "export const getApiUserId = async () => 'viewer';",
      "@/lib/runtime": "export const isRuntimeAvailable = () => true;",
      "@/lib/agent-registry":
        "export const listAgentRegistry = () => [{ id: 'codex', label: 'Codex', available: true, capabilities: { tabSwitching: true } }];",
      "@/lib/agent-execution": "export const executor = { get: () => null };",
      "@/lib/agent-execution/launch":
        "export const provisionAgentWorkspace = async (_user, opts) => { calls.push(opts.dir); }; export const writeInitialPromptWhenReady = () => {};",
      "@/lib/agent-execution/box-workspace":
        "export const ensureBoxWorkspace = async (_tab, dir) => { calls.push(dir); return '/checkout/repository-only'; };",
      "@/lib/agent-execution/worktree-workspace":
        "export const existingWorktree = () => null; export const ensureWorktreeWorkspace = () => '/worktree';",
      "@/lib/agent-config":
        "export const stateFile = { prompt: () => { throw Error('no filesystem writes in this test'); } };",
      "@/db/queries/user-projects":
        "export const getOrgProjects = async () => [{ name: 'Repository only', gitUrl: 'https://github.com/example/project.git', dirPath: null }];",
      "@/db/queries/project-states": "export const persistProjectRuntimeIfNewer = async () => {};",
      "@/db/queries/runtime-snapshots": "export const getRuntimeSnapshot = async () => null;",
      "@/db/queries/pending-commands": "export const enqueueLaunchAgentCommand = async () => '';",
      "@/lib/github-org-token":
        "export const getRepoWriteToken = async () => null; export const lokiKeepsRepo = () => false;",
      "@/lib/agents/launch-machines-load":
        "export const loadLaunchMachines = async () => ({ machines: [] });",
      "@/lib/execution-access": `export const projectChannelLock = () => null;
      export const isFleetInfrastructureAllowed = async () => false;
      export const coldStartWorkspaceDir = () => 'workspace:repository-only';
      export const executionAccessErrorBody = () => ({});
      export const resolveQueuedExecution = async () => ({ ok: false });`,
      "@/lib/machines/command-target":
        "import { z } from 'zod'; export const ComputerId = z.string().optional(); export const commandTarget = async () => null; export const NOT_YOUR_COMPUTER = '';",
      "@/lib/agents/codex": "export const codexModelWarning = () => null;",
    },
    { calls },
  );
  const result = await handlers.POST!(
    new Request("http://localhost/api/agent/launch", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ tab: "Repository only", agent: "codex" }),
    }),
  );
  assert(result.status === 200, "server launch should accept a repository without a folder");
  assert(
    calls.join(",") === "workspace:repository-only,/checkout/repository-only",
    "server must launch into the path returned by checkout",
  );
}

void Promise.all([checkRepoOnly(), checkRepoOnlyServerStart()])
  .then(() => {
    console.log("  ✓ launch-options returns repo-only projects");
    console.log("  ✓ server launch materializes a repo-only checkout");
    console.log(failures === 0 ? "\nall passed" : `\n${failures} failed`);
    process.exitCode = failures === 0 ? 0 : 1;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
