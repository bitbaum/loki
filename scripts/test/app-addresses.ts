// The list of addresses the proxy reads equals the pages and handlers there
// are, so a new page is not a 404 and an address of nothing is not a sign-in.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { APP_ADDRESSES, isUnknownAddress } from "../../src/config/app-addresses";

const first = new Set<string>();
function walk(dir: string, parts: string[]) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      walk(
        path.join(dir, entry.name),
        /^\(.*\)$/.test(entry.name) ? parts : [...parts, entry.name],
      );
    } else if (/^(page|route)\.tsx?$/.test(entry.name) && parts[0] && !parts[0].includes(".")) {
      first.add(parts[0]);
    }
  }
}
walk("src/app", []);
if (process.env.PRINT)
  console.log(
    [...first]
      .sort()
      .map((s) => `  "${s}",`)
      .join("\n"),
  );
else {
  assert.deepEqual([...APP_ADDRESSES].sort(), [...first].sort(), "src/config/app-addresses.ts");
  for (const known of [
    "/",
    "/loki",
    "/projects/x/watch",
    "/share/task/t",
    "/share/deck/t",
    "/api/v1/brief",
    "/sw.js",
  ])
    assert.equal(isUnknownAddress(known), false, known);
  for (const gone of ["/this-page-does-not-exist", "/share", "/projectsx"])
    assert.equal(isUnknownAddress(gone), true, gone);
  // The proxy marks it and next.config sends what is marked to an address with
  // no page, before any page is looked for: never a pass-through, and never a
  // rewrite in the proxy, which is a 500 behind Caddy's https.
  const proxy = fs.readFileSync("src/proxy.ts", "utf8");
  assert.match(
    proxy,
    /isUnknownAddress\((?:req\.nextUrl\.)?pathname\)\)\s*\{[^}]*set\(UNKNOWN_ADDRESS_HEADER/,
  );
  assert.doesNotMatch(proxy, /NextResponse\.rewrite/);
  assert.match(
    fs.readFileSync("next.config.ts", "utf8"),
    /beforeFiles: \[\s*\{\s*source: "\/:path\*",\s*has: \[\{ type: "header", key: UNKNOWN_ADDRESS_HEADER \}\],\s*destination: "\/page-not-found"/,
  );
  assert.equal(isUnknownAddress("/page-not-found"), true);
  console.log("app-addresses: ok");
}
