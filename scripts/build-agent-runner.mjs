/**
 * The headless Loki agent as one file, for a server without a screen
 * (packages/agent, served at /api/agent/daemon).
 *
 * It is scripts/box-runner.ts, the same core Loki Desktop and Loki Cloud run,
 * bundled so that a server needs Node and one package (node-pty) and no copy
 * of this repository. Desktop-only code is reached through dynamic imports
 * that a server never takes; bundling still follows those files, so Electron
 * and the packages that exist only inside the app resolve to empty modules.
 */
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("desktop/package.json", "utf8"));

await build({
  entryPoints: ["scripts/box-runner.ts"],
  outfile: process.argv[2] ?? "public/loki-agent-runner.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  external: ["node-pty", "playwright"],
  alias: { "@home": "./home" },
  define: {
    "process.env.LOKI_RUNNER_BUILT_VERSION": JSON.stringify(version),
    // Several modules run their own command line when they are the file that was
    // started ("import.meta.url is argv[1]"). In one file every one of them
    // would be, so here a module's address never equals the started file.
    "import.meta.url": "__lokiModuleUrl",
  },
  banner: {
    js: `// Loki agent ${version}\nimport { createRequire as __lokiRequire } from "node:module";\nconst require = __lokiRequire(import.meta.url);\nconst __lokiModuleUrl = import.meta.url + "#module";`,
  },
  plugins: [
    {
      name: "no-electron",
      setup(b) {
        const desktopOnly =
          /^(electron|electron-updater|@electron-toolkit\/utils|@sentry\/electron)$/;
        b.onResolve({ filter: desktopOnly }, (args) => ({ path: args.path, namespace: "none" }));
        b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "module.exports = {};" }));
      },
    },
  ],
  logLevel: "warning",
});
