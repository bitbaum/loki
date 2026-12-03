# feat(desktop): Fleet Runner sends its token in an Authorization header (0.8.72)

Branch: `fix/desktop-sse-ticket` (0aa9bec4), off origin/main. Independent of PR A in code; **deploy A first**, because origin/main's bridge does not read the header.

`desktop/src/main/bridge-subscriber.ts` no longer puts the ck_ token in the `/sse` URL; it sends `Authorization: Bearer`. That one file is the only client that opens `/sse` with a token (desktop Electron app and the box runner, `client=runner&channel=cloud`, run the same file; the web app uses tickets; `extension/` has none). Bumps desktop to 0.8.72 and adds the /releases changelog entry.

## Release (nothing is released by this PR)
- Merging does not ship the desktop app. A tag push `fleet-runner-v0.8.72` runs `desktop-release.yml` (macOS, Windows, Linux builds, signed/notarized with the repo's MAC_CSC_*, WIN_CSC_*, APPLE_* secrets), then the `mirror` job publishes to bitbaum/loki-releases with `RELEASES_REPO_TOKEN`. Installed apps pick it up through electron-updater.
- The box runner runs from the repo checkout and restarts on every app deploy, so it moves to the header with the deploy, not the tag.
- `desktop/` has no node_modules here; CI's `check:desktop` typechecks it.


🤖 Generated with [Claude Code](https://claude.com/claude-code)
