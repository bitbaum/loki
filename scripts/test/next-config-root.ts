// The build's root is the project's own folder, wherever it is checked out
// (next.config.ts). On 10 Dec 2026 a session working inside a server's
// sandbox committed that server's home folder here in place of
// `process.cwd()`: the app then built and started on that one machine only,
// and there it would have traced the whole home folder into the release (the
// broken standalone build the comment in the config warns about). Nothing
// failed, because no test builds the app; it was found on 11 Dec when a dev
// server was first started from this branch on another machine.
//
// Reads source. No path of any one machine belongs in the build's config.
import assert from "node:assert/strict";
import fs from "node:fs";

const config = fs.readFileSync("next.config.ts", "utf8");
const code = config
  .split("\n")
  .filter((line) => !line.trim().startsWith("//") && !line.trim().startsWith("*"))
  .join("\n");

// File tracing is pinned to the project's root, and for a build that root is
// the folder the build runs in, with no condition in front of it.
assert.match(code, /outputFileTracingRoot:\s*ROOT\b/);
assert.match(code, /const ROOT = projectRoot\(\);/);
assert.match(
  code,
  /const cwd = process\.cwd\(\);\s*if \(process\.env\.NODE_ENV === "production"\) return cwd;/,
  "a production build's root is the folder it runs in, before anything else is looked at",
);
// The wider root is only ever worked out from where node_modules really is.
assert.match(code, /realpathSync\(path\.join\(cwd, "node_modules"\)\)/);
// A home folder, a root folder or a drive written into the config ties the
// build to one machine.
const machinePath = code.match(/["'`](?:\/home\/|\/root\b|\/Users\/|\/opt\/|[A-Z]:\\)[^"'`]*["'`]/);
assert.equal(
  machinePath,
  null,
  `a machine's own path is written in next.config.ts: ${machinePath?.[0]}`,
);
// A Turbopack root, when one is set, is derived, never written out.
const root = code.match(/turbopack:\s*\{[^}]*root:\s*([^,}\n]+)/);
if (root) assert.doesNotMatch(root[1]!, /^["'`]/, "the Turbopack root is not a written-out path");
console.log("next-config-root: ok");
