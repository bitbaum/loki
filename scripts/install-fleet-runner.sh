#!/usr/bin/env bash
# Earlier name. The installer is scripts/install-loki-desktop.sh.
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/install-loki-desktop.sh" "$@"
