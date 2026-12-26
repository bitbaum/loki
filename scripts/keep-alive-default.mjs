// Loki's server waits longer than Caddy before it drops an idle connection.
//
// Caddy keeps an idle connection to the app for 2 minutes and reuses it; Node
// drops one after 5 seconds. A request sent just as Node hangs up is lost, and
// Caddy does not repeat a POST: the person gets an empty 502. The other apps
// get the setting from scripts/hetzner/launch.sh.tmpl, but a deploy never
// touches Loki's own launch.sh, so Loki's build carries it: the standalone
// server.js reads KEEP_ALIVE_TIMEOUT, and here that name gets a default. A
// value in the environment still wins.
//
// Usage: node scripts/keep-alive-default.mjs <path to standalone/server.js>
import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** Milliseconds; the same number as launch.sh.tmpl (scripts/test/keep-alive-default.ts). */
export const KEEP_ALIVE_MS = 130_000;

const READS = "parseInt(process.env.KEEP_ALIVE_TIMEOUT, 10)";
const READS_WITH_DEFAULT = `parseInt(process.env.KEEP_ALIVE_TIMEOUT || "${KEEP_ALIVE_MS}", 10)`;

/** Next's server.js with the default in it. Throws when Next no longer reads the name. */
export function withKeepAlive(source) {
  if (source.includes(READS_WITH_DEFAULT)) return source;
  if (!source.includes(READS))
    throw new Error("Next's server.js no longer reads KEEP_ALIVE_TIMEOUT the way it did");
  return source.replace(READS, READS_WITH_DEFAULT);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  fs.writeFileSync(file, withKeepAlive(fs.readFileSync(file, "utf8")));
  console.log(
    `→ deploy: idle connections kept ${KEEP_ALIVE_MS / 1000} s, longer than Caddy's 120 s`,
  );
}
