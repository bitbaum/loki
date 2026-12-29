# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: Existing machines get a key after a local yes. Control consent lasts one session. The helper pins the Loki origin. The headless agent asks the screen helper. A laptop walk can use a preview without production pairing.

## Why this engine

The owner wants to sit at a computer from another laptop or a phone: live
picture, keyboard, mouse, low latency, Linux and Wayland first.

| Option | Why it was not chosen |
|---|---|
| JPEG frames at 2 fps (`lib/computer-screen`) | Already shipped; too slow to feel like sitting there. Kept as a fallback for older Loki Desktop. |
| RustDesk | A second product and daemon, its own identity, harder to bind to the Loki account only. |
| GNOME Remote Desktop | GNOME and RDP; not a phone browser. |
| Sunshine / Moonlight | Game streaming, extra clients, ports. |
| **WebRTC + getDisplayMedia / PipeWire portals** | Browser viewer on any device, DTLS-SRTP end to end, outbound only, Wayland capture through the desktop portal. Chosen. |

Loki carries signalling only (`/api/remote/...`). The picture and input travel
peer to peer. STUN (`stun.l.google.com`) finds a direct path. A TURN relay is
not provided: paid relays are not added. If `LOKI_TURN_URL` is already set on
the server, it is used and still cannot read DTLS-SRTP. When the direct path
fails, the viewer says so in plain words and suggests the same Wi‑Fi.

## Session model (generic per machine)

One session: owner, `machineId`, host kind (`desktop` or `browser`),
permission (`view` or `control`). Later, a rented or Tlonix machine uses the
same session: the owner's consent and the permission level stay on the
machine. Today only the owner's person session may open one.

## Consent

- Browser share: the person picks the screen; the tab must stay open; view only.
- Loki Desktop: tray “Show this screen in Loki”. Watching and control are
  asked separately. Control lasts only for that session.
  A banner on the controlled machine has Stop, and Stop ends the session.
  Turning sharing off stops a live stream. Capture uses its own browser
  session, not the main window. Starts on login when that tray option is on.
- A session ends if the viewer tab closes, the signal drops, or no viewer
  heartbeat arrives for 45 seconds. A browser share beats while its tab stays
  open. The desktop host stops when its own heartbeat is refused, or when none
  succeeds for 45 seconds. An older Loki Desktop shows “Update Loki Desktop”
  instead of waiting.
- Adding a computer issues a machine id and a key, once, after the person says
  yes. Watching and control need that key. Another sign-in on the same account
  cannot take the machine.
- A computer already on the account, including one signed in before this key
  existed, keeps its id. On the next start it asks “Pair this machine”. After
  that yes, `POST /api/agent/pair/key` issues the key. Auto-mint in the
  signed-in Loki Desktop window issues the key with the new token, and binds
  it again after a revoked token.
- Watching and control are separate questions. A yes to show the screen does
  not allow the keyboard or mouse. Control lasts only for that session and is
  not written to disk.
- The screen helper sends the token and the machine key only to the Loki
  origin it was started with (`LOKI_WEB_URL`, otherwise the product URL). Any
  other address is refused.
- The bundled headless agent stubs Electron, so a successful import is not
  proof that Electron is there. Screen, input, start and stop go to the helper
  on `~/.loki/screen-helper.sock`.
- macOS and Windows report a graphical session and `portal: false`. Watching
  can be offered. Keyboard and mouse control is not supported there yet.
- The NixOS user services set `NoNewPrivileges`, `LockPersonality`,
  `RestrictRealtime`, `RestrictSUIDSGID`, `SystemCallArchitectures=native`
  and `PrivateTmp`. They do not hide the home folder, the user bus or the
  display, because the portal needs those.

## Laptop walk before merge

Production pairing does not issue a machine key until this change is live.
A walk on a laptop uses a preview or a local server of this branch, not
production pairing.

1. Run this branch’s server, or open its preview, and note that origin.
2. On the laptop, set `LOKI_WEB_URL` to that origin and start Loki Desktop
   or the screen helper from this branch.
3. Sign in or pair against that origin. The client accepts a sign-in from
   that origin even if an older answer has no key; Control waits until the
   key is issued.
4. On the laptop, say yes to “Pair this machine” if asked, then yes to show
   the screen. Control asks separately and lasts only for that session.

## Tlonix companion change

This repository does not change Tlonix. `bitbaum/tlonix`
`distro/pkgs/loki/tlonix-loki.sh` keeps only the token today, around the
claim that reads `.token` (about line 77). After that claim succeeds, the
script must also keep the machine id and the machine key the same answer
now returns:

- `machineId` → `~/.loki/machine-id`, mode 0600
- `machineKey` → `~/.loki/machine-key`, mode 0600

`sign-out` must remove those two files with the token. A computer that
signed in before this change gets the key later, when the updated agent
asks the screen helper to confirm “Pair this machine”.

## Install

`curl -fsSL https://loki.orangecat.ch/install.sh | sh` reads `/etc/os-release`.
On NixOS it runs `nix profile install github:bitbaum/loki#desktop`, which
builds the full agent (tray, share, control, autostart). The NixOS module is
`programs.loki-desktop`.
Tlonix already runs that agent as `loki-agent` (`tlonix.loki`, on in a new
machine's flake). Its docs say not to run Loki Desktop beside it: both read
the same key and would be two agents. On Tlonix the install script does not
run `nix profile install`. The module sees `loki-agent` and starts only a
per-user screen helper on `graphical-session.target`. The helper reports
whether a graphical session and the portal are there, and hosts the screen
when the existing agent asks. Control is offered from that report, not from
whether the machine is listed as a server. The .deb route says it will ask for sudo, then
installs with apt. Each download is checked against the sha512 in
`latest-linux.yml`. A desktop release is cut only by dispatching the release
workflow on main, not by every push.
The Nix package renames the Electron binary to `loki-desktop`, so the app
runs packaged. The Nix desktop workflow installs Nix with `https://nixos.org/nix/install`.
A third-party install action is not on the organisation allow-list, and GitHub
then refuses the workflow before any job starts.
