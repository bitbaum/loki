/** The lines that install Loki Desktop on Linux, for the download page. */
import { APP_URL } from "./brand";

/**
 * Not "curl | sh": without curl that hands sh nothing, and the line ends as if
 * it had worked. This one stops with the shell's own "curl: not found".
 */
export const LINUX_INSTALL_LINE = `curl -fsSL ${APP_URL}/install.sh -o loki-install.sh && sh loki-install.sh`;

/** Stock Nix has both features off and refuses the line without the flag. */
export const NIX_INSTALL_LINE =
  "nix profile install --extra-experimental-features 'nix-command flakes' github:bitbaum/loki#desktop";

export const LINUX_INSTALL = {
  intro:
    "On Linux, paste this one line. It reads which Linux this is and installs the right package.",
  curl: "If it answers “curl: not found”, install curl first, then paste it again.",
  does: "The installer makes Loki Desktop start when you log in. It also removes earlier installs of Loki from this computer, including those under its old name.",
  which: { label: "Which Linux", most: "Most Linux systems", nixos: "NixOS" },
  tlonix: {
    line: "On Tlonix: Loki is already built in",
    unit: "tlonix.loki",
    here: "You’re on Tlonix. There is nothing to install.",
  },
  nixos: {
    line: "On NixOS: run this line",
    flake: "Read the flake",
    flakeUrl: "https://github.com/bitbaum/loki/blob/main/flake.nix",
  },
} as const;
