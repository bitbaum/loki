# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: First write. WebRTC sessions for one machine, browser share, Linux install.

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
peer to peer. A TURN relay, when `LOKI_TURN_URL` is set, still cannot read
DTLS-SRTP.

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
Nix: `nix run github:bitbaum/loki#desktop` and the NixOS module
`programs.loki-desktop`.
