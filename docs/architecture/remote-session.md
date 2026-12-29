# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: Nix CI installs Nix with the official installer. The organisation allow-list refused cachix/install-nix-action, so that workflow never started.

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
  A banner on the controlled machine has Stop. Starts on login when that
  tray option is on.

## Install

`curl -fsSL https://loki.orangecat.ch/install.sh | sh` reads `/etc/os-release`.
On NixOS it runs `nix profile install github:bitbaum/loki#desktop`, which
builds the full agent (tray, share, control, autostart). The NixOS module is
`programs.loki-desktop`. After this change merges, CI on main mints
`fleet-runner-v0.8.109` and the existing desktop-release workflow publishes
the deb and AppImage; `/download` and `install.sh` then serve that version.
The Nix desktop workflow installs Nix with `https://nixos.org/nix/install`.
A third-party install action is not on the organisation allow-list, and GitHub
then refuses the workflow before any job starts.
