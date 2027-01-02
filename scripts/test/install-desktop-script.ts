/**
 * scripts/install-desktop.sh, run for real in an empty home with only the
 * tools a case gives it. Found on clean Ubuntu 24.04 and Debian 12 on
 * 31 Dec 2026: no curl ended as if it had worked, and the checksum needed a
 * python3 that was not there.
 *
 * Run: npx tsx scripts/test/install-desktop-script.ts
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { LINUX_INSTALL_LINE } from "../../src/config/linux-install";

const work = mkdtempSync(join(tmpdir(), "loki-install-"));
const script = resolve("scripts/install-desktop.sh");
const served = join(work, "served");
mkdirSync(served);
const APP = "Loki-Desktop-linux-x86_64.AppImage";
const app = "#!/bin/sh\nexit 0\n";
writeFileSync(join(served, APP), app);
const sum = createHash("sha512").update(app).digest("base64");
const manifest = (sha512: string) =>
  writeFileSync(
    join(served, "latest-linux.yml"),
    `version: 1.2.3\nfiles:\n  - url: ${APP}\n    sha512: ${sha512}\n`,
  );
writeFileSync(join(work, "os-release"), "ID=arch\n");

const real = (tool: string) =>
  spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
// What every case has. Anything a case is about is named by the case.
const BASE = ["sh", "awk", "cat", "chmod", "cp", "cut", "dirname", "grep", "head", "id", "ln"];
BASE.push("mkdir", "mktemp", "mv", "rm", "sed", "tr");
const FAKE: Record<string, string> = {
  uname: "echo x86_64",
  curl: `out=
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift ;; https://*) url=$1 ;; esac; shift; done
if [ -n "$out" ]; then cat "${served}/\${url##*/}" > "$out"; else cat "${served}/\${url##*/}"; fi`,
};
let n = 0;
function install(tools: string[]) {
  const home = join(work, `home${++n}`);
  const bin = join(work, `bin${n}`);
  mkdirSync(home);
  mkdirSync(bin);
  for (const tool of [...BASE, "uname", ...tools]) {
    const at = join(bin, tool);
    if (FAKE[tool]) {
      writeFileSync(at, `#!/bin/sh\n${FAKE[tool]}\n`);
      chmodSync(at, 0o755);
    } else if (real(tool)) symlinkSync(real(tool), at);
    else return null;
  }
  const ran = spawnSync(join(bin, "sh"), [script], {
    encoding: "utf8",
    env: { HOME: home, PATH: bin, LOKI_OS_RELEASE: join(work, "os-release") },
  });
  return {
    status: ran.status,
    said: ran.stdout + ran.stderr,
    installed: existsSync(join(home, ".local/share/loki-desktop/loki-desktop.AppImage")),
    autostart: existsSync(join(home, ".config/autostart/loki-desktop.desktop")),
  };
}

try {
  manifest(sum);
  // Each way of checking the download, without the ones before it.
  for (const tools of [
    ["sha512sum", "base64", "od"],
    ["sha512sum", "base64", "xxd"],
    ["sha512sum", "python3"],
    ["python3"],
  ]) {
    const ran = install(["curl", ...tools]);
    if (!ran) {
      console.log(`  ↷ ${tools.join(" + ")}: not on this computer`);
      continue;
    }
    assert.equal(ran.status, 0, `${tools.join(" + ")}: ${ran.said}`);
    assert.ok(ran.installed && ran.autostart, tools.join(" + "));
    assert.match(ran.said, /starts when you log in\. Earlier installs/);
    console.log(`  ✓ checked with ${tools.join(" + ")}`);
  }

  // Nothing to check with: it names what is missing and installs nothing.
  for (const [tools, named] of [
    [["curl"], /base64 with od or xxd, or python3/],
    [["curl", "base64", "od"], /sha512sum, shasum or python3/],
    [["sha512sum", "base64", "od"], /needs curl, and it is not on this computer/],
  ] as const) {
    const ran = install([...tools])!;
    assert.notEqual(ran.status, 0, "it must not end as if it had worked");
    assert.match(ran.said, named);
    assert.match(ran.said, /Nothing was installed/);
    assert.equal(ran.installed, false);
  }
  console.log("  ✓ a missing tool is named and nothing is installed");

  manifest(createHash("sha512").update("another file").digest("base64"));
  const wrong = install(["curl", "sha512sum", "base64", "od"])!;
  assert.notEqual(wrong.status, 0);
  assert.match(wrong.said, /did not match its published checksum/);
  assert.equal(wrong.installed, false);
  console.log("  ✓ a file that does not match is refused");

  // The page's line, on a computer without curl.
  const bin = join(work, "bin-no-curl");
  mkdirSync(bin);
  symlinkSync(real("sh"), join(bin, "sh"));
  const pasted = spawnSync(join(bin, "sh"), ["-c", LINUX_INSTALL_LINE], {
    encoding: "utf8",
    cwd: work,
    env: { PATH: bin },
  });
  assert.notEqual(pasted.status, 0, "the pasted line fails");
  assert.match(pasted.stderr, /curl.*not found/);
  console.log("  ✓ the page's line fails loudly without curl");

  // loki-desktop --version answers from the launcher, before Electron.
  const launcher = join(work, "loki-desktop");
  writeFileSync(
    launcher,
    readFileSync("desktop/scripts/linux-launcher.sh", "utf8")
      .replaceAll("@EXEC@", "loki-desktop")
      .replaceAll("@VERSION@", "1.2.3"),
  );
  assert.equal(execFileSync("bash", [launcher, "--version"], { encoding: "utf8" }), "1.2.3\n");
  assert.match(
    readFileSync("desktop/src/main/index.ts", "utf8").split("\n")[0]!,
    /version-flag/,
    "the app answers it before anything else starts",
  );
  const pkg = JSON.parse(readFileSync("desktop/package.json", "utf8")) as {
    build: { deb: { fpm: string[]; depends?: unknown }; rpm: { fpm: string[] } };
  };
  assert.ok(pkg.build.deb.fpm.join(" ").includes("--depends libasound2t64 | libasound2"));
  assert.ok(pkg.build.rpm.fpm.join(" ").includes("--depends (alsa-lib or libasound2)"));
  // `depends` would replace electron-builder's own list (GTK, NSS and the rest).
  assert.equal(pkg.build.deb.depends, undefined);
  console.log("  ✓ --version and the sound library");
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log("install-desktop-script: ok");
