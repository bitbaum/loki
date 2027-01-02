/**
 * os-release → package, and browser detection that never names a distro.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LINUX_INSTALL,
  LINUX_INSTALL_LINE,
  NIX_INSTALL_LINE,
} from "../../src/config/linux-install";
import { browserSystem, linuxInstallChoice, saysTlonix } from "../../src/lib/linux-install";

let n = 0;
const check = (name: string, fn: () => void) => {
  fn();
  n++;
  console.log(`  ✓ ${name}`);
};

const os = (id: string, like = "") => `ID=${id}\nID_LIKE="${like}"\n`;

check("Ubuntu, Debian and Mint take the .deb", () => {
  assert.equal(linuxInstallChoice(os("ubuntu", "debian")).package, "deb");
  assert.equal(linuxInstallChoice(os("debian")).package, "deb");
  assert.equal(linuxInstallChoice(os("linuxmint", "ubuntu debian")).package, "deb");
  assert.equal(linuxInstallChoice(os("ubuntu")).needsSudo, true);
});

check("Fedora and openSUSE take rpm", () => {
  assert.equal(linuxInstallChoice(os("fedora")).package, "rpm");
  assert.equal(linuxInstallChoice(os("opensuse-tumbleweed", "opensuse suse")).package, "rpm");
});

check("NixOS takes the Nix route, no sudo", () => {
  const c = linuxInstallChoice(os("nixos"));
  assert.equal(c.package, "nix");
  assert.equal(c.needsSudo, false);
});

check("Arch and an unknown distro take the AppImage", () => {
  assert.equal(linuxInstallChoice(os("arch")).package, "appimage");
  assert.equal(linuxInstallChoice(os("arch")).needsSudo, false);
  assert.equal(linuxInstallChoice("ID=unknownos\n").package, "appimage");
  assert.equal(linuxInstallChoice("").family, "unknown");
});

check("the install script uses the same families", () => {
  const sh = readFileSync("scripts/install-desktop.sh", "utf8");
  assert.match(sh, /ubuntu/);
  assert.match(sh, /linuxmint/);
  assert.match(sh, /nixos/);
  assert.match(sh, /opensuse/);
  assert.match(sh, /curl --proto '=https'/);
  assert.match(sh, /sha512/);
  assert.match(sh, /apt-get install -y/);
  const deb = sh.slice(sh.indexOf("  deb)"), sh.indexOf("  rpm)"));
  assert.ok(
    deb.indexOf("apt-get install -y") < deb.indexOf("remove_old"),
    "the .deb is installed before the old layout is removed",
  );
  const desktopNix = readFileSync("nix/desktop.nix", "utf8");
  assert.match(desktopNix, /src = \.\.\/nix\/desktop-deps;/);
  assert.match(desktopNix, /pnpmRoot = "nix\/desktop-deps"/);
  assert.doesNotMatch(desktopNix, /pname = "loki-root"/);
  assert.match(sh, /will ask for sudo/);
  // The line the script says is the line the page shows.
  const said = sh
    .replace("$NIX_FLAGS", /NIX_FLAGS="(.*)"/.exec(sh)![1]!)
    .replace("$FLAKE", /FLAKE="(.*)"/.exec(sh)![1]!);
  assert.ok(said.includes(`say "  ${NIX_INSTALL_LINE}"`), "script and page show one Nix line");
  assert.match(sh, /programs\.loki-desktop/);
  assert.match(sh, /Do not install a second agent/);
  assert.match(sh, /tlonix\.loki/);
  assert.doesNotMatch(sh, /screen helper/);
  const nix = readFileSync("nix/nixos-module.nix", "utf8");
  assert.match(nix, /existingAgent/);
  assert.match(nix, /!existingAgent/);
  assert.doesNotMatch(nix, /screen-helper/);
  assert.doesNotMatch(sh, /echo \$TOKEN|AUTH_SECRET/);
  assert.doesNotMatch(sh, /install_icons \/usr/);
  assert.match(sh, /fleet-runner-update\.timer/);
  assert.match(sh, /Applications\/FleetRunner/);
  assert.match(sh, /Hidden=true/);
  assert.doesNotMatch(sh, /rm -f "\$HOME\/\.local\/share\/applications\/fleet-runner\.desktop"/);
  assert.match(sh, /id -u/);
  assert.doesNotMatch(sh, /See and control|watch this computer/);
});

check("a browser may say Linux, never a distro", () => {
  assert.equal(browserSystem({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }).system, "linux");
  assert.equal(browserSystem({ userAgent: "Mozilla/5.0", uaPlatform: "Linux" }).system, "linux");
  assert.equal(browserSystem({ userAgent: "Mozilla/5.0 (Windows NT 10.0)" }).system, "win");
  assert.equal(
    browserSystem({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X)" }).system,
    "mac",
  );
  const linux = browserSystem({ userAgent: "Mozilla/5.0 (X11; Ubuntu; Linux x86_64)" });
  assert.equal(linux.system, "linux");
  assert.equal("distro" in linux, false);
});

check("only a Tlonix/ token names a distro", () => {
  const ua = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36";
  assert.equal(saysTlonix(`${ua} Tlonix/26.11`), true);
  assert.equal(saysTlonix("Mozilla/5.0 (X11; Tlonix/26.11; Linux x86_64)"), true);
  assert.equal(saysTlonix(ua), false);
  assert.equal(saysTlonix("Mozilla/5.0 (X11; NixOS; Linux x86_64)"), false);
  assert.equal(saysTlonix(`${ua} NotTlonix/1`), false);
});

check("the page's lines fail loudly and say what the installer does", () => {
  assert.doesNotMatch(LINUX_INSTALL_LINE, /\|\s*(?:ba)?sh/, "curl | sh ends well without curl");
  assert.match(NIX_INSTALL_LINE, /--extra-experimental-features 'nix-command flakes'/);
  assert.match(LINUX_INSTALL.does, /starts Loki when you log in/);
  assert.doesNotMatch(
    JSON.stringify(LINUX_INSTALL),
    /not found/,
    "each shell words it its own way",
  );
  assert.match(LINUX_INSTALL.does, /removes earlier installs/);
});

console.log(`linux-install: ${n} checks passed`);
