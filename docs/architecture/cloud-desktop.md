# A desktop in the cloud: watch and take over an agent with the laptop off

created_date: 2026-12-08
last_modified_date: 2026-12-29
last_modified_summary: The planned cloud desktop picture and take-over use a live session. The JPEG screen routes are gone.

Last verified: 2026-12-08

**Status:** PLAN, not built. **Date:** 2026-12-08.
**Related:** `src/lib/computer-screen.ts` (the screen of your own computer,
shipped with this plan), `docs/architecture/screen.md` (Loki's browser, live),
`src/lib/continue-in-cloud.ts` (moving a session to the cloud).

## Why

On 2026-12-07 the owner said why they run agents on the laptop instead of in
the cloud: on the laptop they can watch Claude click through the screen. They
want that with the laptop off too, from the phone, on the bus. Today:

| Where the agent runs | Watch it | Take over | Laptop off |
|---|---|---|---|
| Laptop, its whole screen | yes (`computer-screen`, Loki Desktop 0.8.75+) | yes on Linux/X11 | no |
| Cloud, Loki's own browser | yes (`screen.md`) | yes | yes |
| Cloud, a whole desktop (any app) | **no: this plan** | no | — |

The browser covers most of what agents do on screens. The gap is everything
else: desktop apps, a second browser profile, an agent using Claude's
computer-use tool on a full desktop.

## What it is

One virtual desktop per watched cloud session, on a machine that is not the
app box:

- **Display:** `Xvfb :N` (a screen in memory) with a small window manager.
- **The agent's hands:** Claude's computer-use tool (or any agent) drives it
  through `xdotool` and screenshots, the same calls `computer-screen` already
  uses (`xdotoolCalls`), never a shell string.
- **The picture:** a live session, the same viewer as a computer's screen
  (`docs/architecture/remote-session.md`). The runner captures `:N` with
  `ffmpeg -f x11grab` (or `import -window root`) only while someone watches.
  The Browser view's switch gets a third choice, "Cloud desktop".
- **Take over:** the live session carries input. The cloud runner presses on
  `:N`. The consent rule changes shape: no person sits at a cloud desktop, so
  the owner's account owns it and a take-over pauses the agent until "Hand
  back", exactly as Loki's browser does (`screen.md`, "Who drives").

## Why not on the app box now

From Loki's records on 2026-12-08 (`ask_loki`, undated snapshots; re-measure
on the box before acting): 8 cores and 15 GB RAM, 89% disk, about 21
`next-server` processes, and an open load alert at **69.8 on 8 cores**
(threshold 16). A desktop costs roughly a Chromium per session (300–500 MB)
plus Xvfb (~50 MB) and a capture process. Putting that next to every app the
box serves would slow all of them. The agents' browser already runs there.
Desktops do not, until the box has room or they get their own machine.

## Cost, measured against real prices

Hetzner's price table for new orders from 2026-06-15, EU, excluding VAT
([docs.hetzner.com, price adjustment](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)),
plus €0.50/month per IPv4:

| Machine | vCPU / RAM | €/month incl. IPv4 | Desktops at once (estimate, to be measured) |
|---|---|---|---|
| CX23 | 2 / 4 GB | ~5.99 | 2–3 |
| CX33 | 4 / 8 GB | ~8.99 | 5–6 |

The cheap CX line has been reported unavailable to order at times. Check the
console before planning on it. The "desktops at once" column is an estimate
from per-desktop memory above, not a measurement. Phase 1 replaces it with
one.

## Phases, each with a gate

1. **Measure (no new spend).** On the app box at a quiet hour: start one
   `Xvfb` + window manager + Chromium, sample `free -m` and load for 10
   minutes with a viewer attached at 2 fps, stop it. Write the numbers here.
   *Gate:* per-desktop RAM and CPU are known.
2. **Prototype on whichever machine the numbers allow.** The box-runner
   gains `desktop_start`/`desktop_stop` for one session, capture through the
   existing frame route, input through `xdotoolCalls`. *Gate:* the owner
   watches a cloud agent use a desktop app from the phone, takes over, hands
   back, and nothing else on the box slows (the load alert stays shut).
3. **A machine of its own** if phase 1 says the box cannot carry it: one
   CX33 named for this, joined to the fleet through `forge-ops` like the
   others, with the owner's yes on the spend first. *Gate:* the owner
   approved the monthly cost.
4. **Ship it as a plan feature.** Cloud desktops count against the account's
   allowance (`project_bitbaum_plans_and_own_key`). *Gate:* pricing decided.

## What this plan will not do

- It will not move a laptop's own desktop to the cloud. A laptop's screen is
  its own; "Continue in the cloud" moves the work (git and the conversation),
  and the cloud desktop starts fresh.
- It will not run desktops on the app box while the load alert is open.
