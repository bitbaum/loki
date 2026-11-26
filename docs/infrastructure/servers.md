Last verified: 2026-11-23

# Servers

This is the one place for server facts: size, location, IP, and what runs on
each machine. Other documents link here and do not restate these facts. The
rule is in `bitbaum/fleet` `AGENTS.md`, "Documents go stale — check live, date
every fact". Check the live source before acting on anything below, and
re-verify any fact older than 14 days.

## `gitea`

- IP 188.245.155.231, Nuremberg, 2 vCPU / 4 GB RAM / 40 GB local disk,
  €5.93/mo (verified 2026-11-23 via Hetzner console).
- Runs git.orangecat.ch (Gitea) and the Actions runner `nbg-host-1`.
- It is too small for the loki and orangecat `verify`, so heavy verify was
  routed to the laptop runner `g-latitudee7470`.

## `bitbaum`

- IP 167.233.22.31, Falkenstein.
- Runs all apps and the Loki cloud builder.
- Size: NOT verified since 2026-09-04. It was measured as a CX33 (4 vCPU /
  8 GB) on that date. Re-verify it in the Hetzner console.

## DNS

- git.orangecat.ch and orangecat.ch resolve to different IPs (verified
  2026-11-23 via DNS).
