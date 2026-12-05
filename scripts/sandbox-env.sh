#!/usr/bin/env sh
# Sourced, not run: `. scripts/sandbox-env.sh`.
#
# Makes the gate runnable inside a lane's sandbox on the box. Two things the
# sandbox lacks that a laptop and CI have:
#
#  - Chromium's shared libraries (libnss3 and friends) are not installed
#    system-wide; the box keeps an unpacked copy under ~/.cache. Without
#    LD_LIBRARY_PATH every *-browser test dies at launch with
#    "error while loading shared libraries".
#  - There are no system fonts, so Chromium measures every text box as zero
#    wide and the layout tests fail on a page that is fine. A fontconfig file
#    pointing at the DejaVu copy in the same cache fixes it.
#
# Both are set only when missing and only when the cache is there, so this is
# a no-op on a laptop and in CI. node-pty needs its native build
# (build/Release/pty.node); when it is absent the unit suite fails in a way
# that reads like a code error, so say what it is instead.
_sbx_arch_dir="usr/lib/x86_64-linux-gnu"
for _sbx_root in "$HOME/.cache/pw-libs/root" "$HOME/.cache/chromelibs/root"; do
  if [ -f "$_sbx_root/$_sbx_arch_dir/libnss3.so" ] && ! [ -f "/$_sbx_arch_dir/libnss3.so" ]; then
    case ":${LD_LIBRARY_PATH:-}:" in
      *":$_sbx_root/$_sbx_arch_dir:"*) ;;
      *) LD_LIBRARY_PATH="$_sbx_root/$_sbx_arch_dir${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}" ;;
    esac
    export LD_LIBRARY_PATH
  fi
  if [ -z "${FONTCONFIG_FILE:-}" ] && [ -d "$_sbx_root/usr/share/fonts/truetype/dejavu" ] &&
    ! [ -d /usr/share/fonts/truetype ]; then
    _sbx_fc="${TMPDIR:-/tmp}/loki-fonts-$(id -u).conf"
    printf '%s\n' '<?xml version="1.0"?>' '<!DOCTYPE fontconfig SYSTEM "fonts.dtd">' '<fontconfig>' \
      "  <dir>$_sbx_root/usr/share/fonts/truetype/dejavu</dir>" \
      "  <cachedir>${TMPDIR:-/tmp}/loki-fontcache-$(id -u)</cachedir>" '</fontconfig>' > "$_sbx_fc" 2>/dev/null &&
      export FONTCONFIG_FILE="$_sbx_fc"
  fi
done
if [ -d node_modules/node-pty ] && ! [ -f node_modules/node-pty/build/Release/pty.node ] &&
  ! ls node_modules/node-pty/prebuilds/"$(uname -s | tr 'A-Z' 'a-z')"-* >/dev/null 2>&1; then
  echo "  ⚠ node-pty has no native build here (node_modules/node-pty/build/Release/pty.node)."
  echo "    Tests that open a terminal will fail for that reason, not for your change."
  echo "    Fix with: pnpm rebuild node-pty"
fi
unset _sbx_root _sbx_arch_dir _sbx_fc
