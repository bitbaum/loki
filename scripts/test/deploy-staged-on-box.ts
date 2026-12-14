// deploy-hetzner.sh can swap in a build the box already holds (LOKI_STAGED_ON_BOX).
// That path copies over the LIVE app directory, so the files that live only on the
// box (.env, launch.sh, backups) must be kept by it exactly as by the laptop rsync,
// and --delete must not be lost (stale chunks of an old build would pile up).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const sh = readFileSync("scripts/deploy-hetzner.sh", "utf8");

const keep = sh.match(/RSYNC_KEEP=\(([^)]*)\)/)?.[1] ?? "";
for (const f of ["'.env'", "'launch.sh'", "'backups'"]) {
  assert.ok(keep.includes(`--exclude ${f}`), `${f} is kept on the box by every copy of a build`);
}

const onBox = sh.match(/ssh "\$HOST" "rsync ([^"]*)"/)?.[1] ?? "";
assert.match(onBox, /--delete/, "the on-box copy removes files the new build no longer has");
assert.match(onBox, /\$\{RSYNC_KEEP\[\*\]\}/, "the on-box copy uses the same keep list");
assert.match(
  onBox,
  /'\$STAGED\/' '\$APP_DIR\/'/,
  "the on-box copy goes from the staged dir to the app dir",
);

const laptop = sh.match(/rsync -az --delete -e "\$RSYNC_SSH" ([^\n]*)/)?.[1] ?? "";
assert.match(laptop, /\$\{RSYNC_KEEP\[@\]\}/, "the laptop rsync uses the same keep list");

assert.match(
  sh,
  /test -d '\$STAGED\/\.next\/static'/,
  "a staged build without static assets is refused",
);
assert.match(
  sh,
  /elif \[ ! -d "\$STANDALONE\/\.next\/static" \]/,
  "without a staged build the local check still applies",
);

// The bridge's built files come from the staged build, never from this checkout
// (which has none): its sources sync without --delete reaching dist, then dist is
// copied on the box. Without this the bridge would lose dist on every staged deploy.
assert.match(
  sh,
  /\[ -n "\$STAGED" \] && BRIDGE_DIST_KEEP=\(--exclude 'dist'\)/,
  "bridge sources sync leaves dist alone",
);
assert.match(sh, /"\$\{BRIDGE_DIST_KEEP\[@\]\}"/, "the bridge rsync uses that exclusion");
assert.match(
  sh,
  /rsync -a --delete '\$\{STAGED%\/\.next\/standalone\}\/bridge\/dist\/' '\$BRIDGE_DIR\/dist\/'/,
  "bridge/dist is copied from the staged build on the box",
);

console.log("deploy-staged-on-box: ok");
