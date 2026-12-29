#!/bin/sh
# Check or refresh the two fixed hashes in nix/desktop.nix.
#   bash scripts/nix/desktop-hashes.sh --check
#   bash scripts/nix/desktop-hashes.sh --write
#
# desktop/package-lock.json feeds npmDeps. nix/desktop-deps/pnpm-lock.yaml
# feeds pnpmDeps: only the packages the desktop build resolves. The root
# pnpm lockfile is not an input. A change to either desktop lockfile fails
# --check and prints the hash to put back.

set -eu
cd "$(dirname "$0")/../.."

mode="${1:-}"
case "$mode" in
  --check | --write) ;;
  *)
    echo "Usage: bash scripts/nix/desktop-hashes.sh --check|--write" >&2
    exit 2
    ;;
esac

fake='sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='

# Nix copies the working tree. A local node_modules makes the pnpm fetch fail
# before it can report a hash, so the check uses a copy without it.
clean=$(mktemp -d)
trap 'rm -rf "$clean"' EXIT
tar --exclude=./node_modules --exclude=./desktop/node_modules --exclude=./nix/desktop-deps/node_modules --exclude=./.git \
  --exclude=./result --exclude=./.next -cf - . | tar -xf - -C "$clean"

got_hash() {
  # $1 is a nix expression that builds a fixed-output derivation with fakeHash.
  log=$(mktemp)
  if (cd "$clean" && nix build --impure --no-link --print-build-logs --expr "$1") >"$log" 2>&1; then
    echo "hash check built with the fake hash; the fetcher did not enforce it" >&2
    rm -f "$log"
    exit 1
  fi
  hash=$(sed -n 's/.*got:[[:space:]]*\(sha256-[A-Za-z0-9+/=]*\).*/\1/p' "$log" | tail -n 1)
  if [ -z "$hash" ]; then
    echo "nix did not print the hash it got" >&2
    tail -n 20 "$log" >&2
    rm -f "$log"
    exit 1
  fi
  rm -f "$log"
  printf '%s\n' "$hash"
}

npm_expr='let pkgs = import (builtins.getFlake (toString ./.)).inputs.nixpkgs { system = "x86_64-linux"; }; in pkgs.fetchNpmDeps { src = ./desktop; hash = "'"$fake"'"; }'
pnpm_expr='let pkgs = import (builtins.getFlake (toString ./.)).inputs.nixpkgs { system = "x86_64-linux"; }; in pkgs.fetchPnpmDeps { pname = "loki-desktop-deps"; version = "0"; src = ./nix/desktop-deps; fetcherVersion = 5; hash = "'"$fake"'"; }'

pinned_npm=$(sed -n '/npmDeps = fetchNpmDeps/,/hash = /s/.*hash = "\(sha256-[^"]*\)".*/\1/p' nix/desktop.nix | head -n 1)
pinned_pnpm=$(sed -n '/pnpmDeps = fetchPnpmDeps/,/hash = /s/.*hash = "\(sha256-[^"]*\)".*/\1/p' nix/desktop.nix | head -n 1)

got_npm=$(got_hash "$npm_expr")
got_pnpm=$(got_hash "$pnpm_expr")

if [ "$mode" = --write ]; then
  sed -i "s|$pinned_npm|$got_npm|" nix/desktop.nix
  sed -i "s|$pinned_pnpm|$got_pnpm|" nix/desktop.nix
  echo "Wrote npmDeps $got_npm"
  echo "Wrote pnpmDeps $got_pnpm"
  exit 0
fi

fail=0
if [ "$pinned_npm" != "$got_npm" ]; then
  echo "npmDeps hash is out of date."
  echo "  pinned: $pinned_npm"
  echo "  got:    $got_npm"
  echo "  fix:    bash scripts/nix/desktop-hashes.sh --write"
  fail=1
fi
if [ "$pinned_pnpm" != "$got_pnpm" ]; then
  echo "pnpmDeps hash is out of date."
  echo "  pinned: $pinned_pnpm"
  echo "  got:    $got_pnpm"
  echo "  fix:    bash scripts/nix/desktop-hashes.sh --write"
  fail=1
fi
exit "$fail"
