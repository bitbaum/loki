/** The lines that install Loki Desktop on Linux, for the download page. */
import { APP_URL } from "./brand";

/**
 * Not "curl | sh": without curl that hands sh nothing, and the line ends as if
 * it had worked. This one stops, and the shell itself says curl is missing.
 */
export const LINUX_INSTALL_LINE = `curl -fsSL ${APP_URL}/install.sh -o loki-install.sh && sh loki-install.sh`;

/** Stock Nix has both features off and refuses the line without the flag. */
export const NIX_INSTALL_LINE =
  "nix profile install --extra-experimental-features 'nix-command flakes' github:bitbaum/loki#desktop";

export const LINUX_INSTALL = {
  intro: "Paste this line in a terminal:",
  other: "On other Linux systems: run this line",
  does: "It starts Loki when you log in and removes earlier installs, also under its old name.",
  which: { label: "Which Linux", most: "Most Linux systems", nixos: "NixOS" },
  tlonix: {
    line: "On Tlonix: Loki is already built in",
    unit: "tlonix.loki",
    here: "You’re on Tlonix. There is nothing to install.",
    open: "Open Loki",
  },
  nixos: {
    line: "On NixOS: run this line",
    flake: "Read the flake",
    flakeUrl: "https://github.com/bitbaum/loki/blob/main/flake.nix",
  },
} as const;
