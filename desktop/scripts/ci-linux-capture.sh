#!/usr/bin/env bash
#
# Proves that the packaged screen-capture helper produces frames with what a
# stock Kubuntu or Ubuntu desktop has, and nothing more.
#
#   desktop/scripts/ci-linux-capture.sh <dist/linux-unpacked>
#
# The helper used to hand the encoding to gst-launch-1.0. That command is in
# the package gstreamer1.0-tools, which those desktops do not install, so a
# session on a stock Kubuntu 26.04 got the desktop's yes and then no picture
# (31 Dec 2026). The helper now encodes in its own process with GStreamer's
# Python binding, which they do install. Nothing had run the helper as it was
# packaged, on the packages a real desktop has.
#
# The caller installs exactly these, as the stock desktop has them:
#   python3-gi gir1.2-gstreamer-1.0 gstreamer1.0-plugins-base
#   gstreamer1.0-plugins-good gstreamer1.0-pipewire

set -euo pipefail

app="$(cd "${1:?usage: $0 <linux-unpacked>}" && pwd)"
helper="$app/resources/remote-portal.py"
[ -f "$helper" ] || { echo "::error::The capture helper is not in the packaged app." >&2; exit 1; }

# The system's Python, as the packaged app uses it. A Python from
# actions/setup-python has no desktop bindings and is not what a person runs.
py=/usr/bin/python3
work="$(mktemp -d)"
export GST_REGISTRY="$work/registry.bin"

probe="$("$py" "$helper" probe)"
echo "probe: $probe"
"$py" -I -c '
import json, sys
report = json.loads(sys.argv[1])
if report["path"] != "in-process" or report["missing"]:
    sys.exit("::error::With a stock desktop'"'"'s packages the helper must encode in its own process. It said: %s" % report)
' "$probe"

"$py" "$helper" selftest > "$work/frames.bin"
"$py" -I -c '
import struct, sys
data = open(sys.argv[1], "rb").read()
count = offset = 0
for _ in range(1000):
    if offset + 4 > len(data):
        break
    size = struct.unpack(">I", data[offset:offset + 4])[0]
    frame = data[offset + 4:offset + 4 + size]
    if len(frame) != size or frame[:2] != b"\xff\xd8" or frame[-2:] != b"\xff\xd9":
        sys.exit("::error::The helper wrote something that is not a length and a JPEG.")
    count += 1
    offset += 4 + size
if count < 3 or offset != len(data):
    sys.exit("::error::Expected three whole frames, got %d." % count)
print("frames: %d, %d bytes, each a length and a whole JPEG" % (count, len(data)))
' "$work/frames.bin"

if command -v gst-launch-1.0 >/dev/null 2>&1; then
  echo "gst-launch-1.0 is on this image too. The helper did not use it."
else
  echo "gst-launch-1.0 is absent here, as on a stock Kubuntu. The helper did not need it."
fi
