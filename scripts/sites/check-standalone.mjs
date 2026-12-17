#!/usr/bin/env node
// check-standalone.mjs — fail the build when a site page could not render.
//
// A site page (/s/<slug>, /site-preview/<id>) loads react, react-dom/server
// and @bitbaum/sitekit from node_modules at run time, past the bundler, so
// nothing but next.config.ts's outputFileTracingIncludes puts them in the
// standalone. Those keys are globs; on 2026-12-17 they matched no route, the
// build passed, and every site page on the live server answered 500.
// This reads the built standalone and refuses a release that repeats it.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const SITE_RENDER_ENTRIES = [
  "react/index.js",
  "react-dom/server.node.js",
  "@bitbaum/sitekit/dist/react/index.js",
];

export function missingSiteRenderFiles(standaloneDir, exists = existsSync) {
  return SITE_RENDER_ENTRIES.filter((entry) => !exists(join(standaloneDir, "node_modules", entry)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? join(process.cwd(), ".next", "standalone");
  if (!existsSync(dir)) {
    console.log("check-standalone: no standalone build here, nothing to check");
    process.exit(0);
  }
  const missing = missingSiteRenderFiles(dir);
  if (missing.length > 0) {
    console.error(
      "check-standalone: site pages would answer 500. Missing from the build:\n" +
        missing.map((m) => `  node_modules/${m}`).join("\n") +
        "\nFix the outputFileTracingIncludes keys in next.config.ts.",
    );
    process.exit(1);
  }
  console.log("check-standalone: site renderer is in the build");
}
