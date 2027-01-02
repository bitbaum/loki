# Loki Desktop

created_date: 2026-04-05
last_modified_date: 2026-12-30
last_modified_summary: Release tags are loki-desktop-v. The Linux package name is loki-desktop.

Linux: `curl -fsSL https://loki.orangecat.ch/install.sh -o loki-install.sh && sh loki-install.sh`. NixOS: `nix profile install --extra-experimental-features 'nix-command flakes' github:bitbaum/loki#desktop`.
Tlonix already runs Loki's agent (`tlonix.loki`). Do not install a second one.
The NixOS module `programs.loki-desktop` installs the package. When `loki-agent`
is already a user service, the module does not start Loki Desktop.

This is the native desktop application — the **local runtime** for Loki
on the user's own machine. It is optional: cloud is
the default builder, and a project runs here only when its stored routing
decision says so ("Runs on" in Control → project profile, or a laptop-only
checkout).

The shipped design is documented in `docs/architecture/box-owned-pty-executor.md`
and `docs/development/cloud-local-workflows.md`. `docs/desktop-app.md` and
the archived PTY ownership note are the historical decision records.

## Current status

- Packaged native app (AppImage + .deb produced via electron-builder;
  macOS/Windows builds via `.github/workflows/desktop-release.yml`).
- **Ships in web-shell mode**: the main window loads
  `https://loki.orangecat.ch` directly and the user gets the exact same
  React tree the browser serves, plus native bits (tray, OS notifications on
  agent idle, persistent NextAuth cookies). One UI, two surfaces.
- Native IPC remains available via the preload-injected `window.lokiDesktop`
  bridge — the web app detects Loki Desktop via the `LokiDesktop/<version>` UA
  suffix and calls into the local runtime where it makes sense.
- **Owns every agent PTY.** A dispatch claimed from `pending_commands` spawns
  the agent CLI in a node-pty PTY inside the runner's own process tree
  (`src/main/pty-runtime.ts`, the same core the headless box runner uses) and
  writes the prompt there. An inject for a project with no live owned PTY
  fails loudly ("no running agent for … — dispatch to start one") and the
  cloud enqueues a dispatch instead. There is no multiplexer: no zellij binary
  is bundled, no `LOKI_RUNNER_PTY` switch exists.
- **No tab focus, no restore.** `focus_tab` is retired (the runner rejects it;
  watch the agent in the web terminal). There is no cold-start restore on boot
  and no Settings "Restoration" section — an agent runs while its PTY runs.
- Agent installers ("Install X" on Control) run in an owned PTY watchable in
  the web terminal. Peek reads the owned PTY buffer; the "This computer"
  terminal streams it live and accepts keystrokes.
- Real `home/` integration in the main process: loads your projects config
  from agent-projects.conf, uses `decide()`, renders prompts via the
  orchestration layer (`renderTaskForAdapter`) on every dispatch.
- The embedded `home/watcher` reacts to `~/.loki/sessions/*.md` changes
  and fires a native OS notification on every `worker.idle` event —
  fire-and-walk-away UX.

### Overriding the shell URL

```bash
# Point the desktop at the hosted production app (default)
LOKI_WEB_URL=https://loki.orangecat.ch ./Loki-Desktop-*.AppImage

# Or against a local dev server
LOKI_WEB_URL=http://localhost:3000 ./Loki-Desktop-*.AppImage
```

## Get the runnable app

End users should grab a signed installer from the
[download page](https://loki.orangecat.ch/download). For a local build
from source:

```bash
git clone https://github.com/bitbaum/loki.git
cd loki/desktop
npm install
npm run dist:linux    # or dist:mac / dist:win on those platforms
```

Then run:

```bash
chmod +x dist/Loki-Desktop-*.AppImage
./dist/Loki-Desktop-*.AppImage
```

(Or install the .deb / .dmg / .exe.)

On launch, the app loads the Loki control plane directly. Sign in with
the same account you use on the web; native APIs are injected via
`window.fleetRunner`, and the embedded watcher fires native notifications when
local agents go idle.

## Dev (for contributors)

```bash
cd desktop
npm install
npm run dev
```

## Packaging

```bash
npm run dist          # current platform
npm run dist:linux    # AppImage + deb
# etc.
```

## Cutting a release

`.github/workflows/desktop-release.yml` builds Loki Desktop for macOS, Windows,
and Linux in one run and uploads the signed installers to a GitHub
Release. To cut a release:

```bash
cd desktop
npm version patch     # or minor/major — bumps package.json + creates a commit
git tag loki-desktop-v$(node -p "require('./package.json').version")
git push --follow-tags
gh workflow run desktop-release.yml --ref loki-desktop-v$(node -p "require('./package.json').version")
```

The last line is what starts the release, and only a person runs it. Pushing a
tag, bumping the version or merging starts nothing, and the workflow refuses a
run that a bot started. The tag's commit must be on main with green checks.

The workflow takes ~10 minutes. Once it's green, the binaries are at:

- `https://github.com/bitbaum/loki-releases/releases/latest/download/Loki-Desktop-linux-x86_64.AppImage`
- `https://github.com/bitbaum/loki-releases/releases/latest/download/Loki-Desktop-linux-amd64.deb`
- `https://github.com/bitbaum/loki-releases/releases/latest/download/Loki-Desktop-mac-x64.dmg`
- `https://github.com/bitbaum/loki-releases/releases/latest/download/Loki-Desktop-mac-arm64.dmg`
- `https://github.com/bitbaum/loki-releases/releases/latest/download/Loki-Desktop-win-x64.exe`

To test the workflow without minting a real release, dispatch it manually from
the Actions tab with `dry_run: true` — it builds on all three runners but
skips the publish step.

## Relation to existing code

- Builds on the `home/` pure pieces (state, decide, render, watcher) and the
  shared executor in `src/lib/agent-execution/`.
- The headless box runner (`scripts/box-runner.ts`,
  `loki-box-runner.service` on Hetzner) reuses this runner core without
  Electron; it is the default builder.

See the root
`content/thoughts/loki-desktop-and-the-remote-control-plane-architecture.md`
for the strategic "why".
