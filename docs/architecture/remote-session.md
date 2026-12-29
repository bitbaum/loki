# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: Review fixes: Stop ends the session, sharing off stops capture, sessions expire, host is the machine credential, Wayland portal input, verified downloads, Nix production build.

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
- Loki Desktop: tray “Show this screen in Loki” and “Let Loki take over”.
  A banner on the controlled machine has Stop, and Stop ends the session.
  Turning sharing off stops a live stream. Capture uses its own browser
  session, not the main window. Starts on login when that tray option is on.
- A session ends if the viewer tab closes, the signal drops, or no heartbeat
  arrives. An older Loki Desktop shows “Update Loki Desktop” instead of waiting.

## Install

`curl -fsSL https://loki.orangecat.ch/install.sh | sh` reads `/etc/os-release`.
On NixOS it runs `nix profile install github:bitbaum/loki#desktop`, which
builds the full agent (tray, share, control, autostart). The NixOS module is
`programs.loki-desktop`. The .deb route says it will ask for sudo, then
installs with apt. Each download is checked against the sha512 in
`latest-linux.yml`. A desktop release is cut only by dispatching the release
workflow on main, not by every push.
The Nix desktop workflow installs Nix with `https://nixos.org/nix/install`.
A third-party install action is not on the organisation allow-list, and GitHub
then refuses the workflow before any job starts.
