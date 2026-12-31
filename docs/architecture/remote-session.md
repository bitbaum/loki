# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-31
last_modified_summary: Document session cleanup, bounded signaling and the single-process deployment requirement.

This note is the design #2030 implements. The Linux install and Nix package are #2031.

## Pairing

A machine key is minted only after a signed-in person approves it in the Loki
web app, and only when the client asks to pair.

1. The machine calls `POST /api/agent/pair` and says it wants to pair. It
   receives a short code and a secret. The code lasts 10 minutes (`PAIRING_MS`).
   The machine shows the code on its own screen.
2. The person opens the approval screen while signed in as a person. The
   screen shows the machine name and when it asked. The person types the code
   and says yes. `POST /api/agent-tokens/pair` uses `getPersonSessionUserId`,
   the same person-only check as `agent-tokens/desktop/route.ts`. A `ck_*`
   token, and a browser session opened with one, are refused. Twenty tries in
   ten minutes are allowed; further tries wait.
3. The machine calls `POST /api/agent/pair/claim` with its secret, once. The
   server issues the machine id and the key only because that client asked to
   pair. The machine stores the id in `~/.loki/machine-id` and the key in
   `~/.loki/machine-key`, both mode 0600. The server stores only a sha256 of
   the key.

Older clients share that claim route (`packages/agent/bin/loki-agent.js`
around line 111). They call claim without asking to pair. The claim still
returns the token those clients already expect. It does not issue a machine
key and does not create a machine row. A key and a machine row are issued
only when the client explicitly asked for pairing.

An account token alone cannot mint a machine key. Auto-mint issues a `ck_*`
token and nothing else. A machine id the client invents is refused for host
actions: the server issued the id with the key, and a host request names that
id together with the key and the token issued at pairing. That token may host.
A different `ck_*` token of the same account may not.

Re-pairing lets the person replace the existing machine and keep its id,
name, shares and listings. The approval screen offers the machines already on
the account. If the person picks one, the new key and token attach to that
row. The old key is revoked, and the away settings on that machine are reset
to off. Work, shares and listings tied to that id stay on it. If the person
does not pick one, the server issues a new id. Pairing is started again from
Loki Desktop, or from the machine page in Compute, which tells the person to
open Loki Desktop on that computer and show a new code.

A claim that the client never collects expires with the code and leaves no
machine row. A collected pairing that asked to pair creates or updates one
row.

The key is rotated by pairing again. It is revoked when the person removes
the machine, signs out that computer, or revokes the token issued with the
key. After revocation the old key cannot host, and a live session ends.

## Consent

Viewing and control are asked of the person at the computer at the moment of
use, unless that machine allows the same thing while the person is away.

- Loki Desktop shows the dialogs. Deny is the default. A dialog left
  unanswered for two minutes counts as Deny.
- A yes to see the screen does not allow the keyboard or mouse.
- Control is a second yes, for that session only. A platform that cannot
  send input does not ask for control.
- Both answers live in memory for that session. They are never written to
  `~/.loki/screen-share.json` or any other file.
- After the dialogs, the host asks the server again that the session is still
  open, still for this machine, and still the same permission.
- Consent is Loki's own card, on top, with a countdown from `REMOTE_CONSENT_TIMEOUT_MS`. The host reports timed-out, declined, cannot-capture, locked and offline as separate results. After Allow, the picture has `REMOTE_CONNECT_TIMEOUT_MS` to start. A track with no frame is not treated as a picture.
- Turning on “Show this screen in Loki” asks the desktop once, while the person is at the computer. View uses the screen-cast portal. Control uses the remote-desktop portal. The restore token is stored in `~/.loki` with mode 0600. KDE also records the grant for the app id `loki-desktop` after that yes. “Stop sharing this screen” in the tray, and the same action on the machine page, delete the token.
- A banner stays visible for the whole session, with Stop. Compute's View button creates the session. A stopped or unknown session shows that it ended.
- The agent advertises `canShareScreen`. From 0.8.111, Loki Desktop sends it as true only when a portal or X11 capture path is available. When the field is missing, Loki Desktop 0.8.109 or newer with a graphical session still counts as capable. The headless agent, and an older Desktop, do not. An online machine that cannot share is not called offline. View and Control stay disabled, with the reason. On Tlonix that reason is to turn on screen sharing in Tlonix settings (`tlonix.loki.screenHelper` once it ships) and to update with `tlonix update`. A headless agent is called the Loki agent, not Loki Desktop.

Watching a computer while the person is away stays. It is allowed only for a
machine the person has paired. Turning on "allow viewing while I'm away"
needs both a local dialog on that paired machine and a fresh authentication
recorded on the server for that session. Only a real interactive sign-in
stamps it: credentials, OAuth, a magic link, an email code, or a passkey,
completed in that request. A desktop-window handoff does not stamp. Setting
a first password, linking an OAuth provider, adding a passkey, and changing
the email need a stamp that is already fresh, and none of them writes a new
stamp. A handoff session is new, so AccountKit's session age would call it
fresh; the stamp is what those actions check. A password check on the same
session stamps it again, and that check uses AccountKit's own verifier, so an old password
fails after a reset. A person with no password signs in again, or uses a
passkey if they have one. Sign-out clears the stamp on the server. A time
sent by the browser is ignored. This holds for an Auth.js session and for an
AccountKit session. A single web session alone can never turn it on. The machine
shows a visible indicator for the whole unattended view. The server writes an
audit record when that view opens and when it ends. The person can turn the
setting off, and turning it off ends an unattended view at once.

Unattended control stays off unless it is turned on separately, the same way:
a local dialog on that paired machine and a fresh sign-in in the web app. A
single web session alone can never turn it on. That setting has its own
indicator, its own audit record, and the same revocation. Viewing while away
does not turn control on.

The consenting process is Loki Desktop in the graphical session, outside any
sandboxed agent. Sandboxed work cannot answer the dialog. In-memory consent
is enough only while that process is the one that shows the dialog. A file
under `~/.loki` is not a consent record, because sandboxed work can write it.
The away settings live on the server, on the paired machine's row, and only
the signed-in person can ask to change them. The machine's yes is what turns
a setting on.

## The picture on Wayland

On a Wayland desktop the picture comes from `desktop/resources/remote-portal.py`.
It asks the desktop for the screen (the portal), receives a PipeWire stream,
and writes JPEG frames to Loki Desktop, each with its length in front.

- The helper encodes the frames in its own process, through GStreamer's Python
  binding. A stock Kubuntu or Ubuntu desktop has every part of that:
  `python3-gi`, `gir1.2-gstreamer-1.0`, `gstreamer1.0-pipewire`,
  `gstreamer1.0-plugins-base` and `gstreamer1.0-plugins-good`. It does not have
  `gst-launch-1.0` (package `gstreamer1.0-tools`). The helper used to need that
  command, so a session on a stock Kubuntu 26.04 got the desktop's yes and
  then no picture (31 Dec 2026). The command is kept as a second way only.
- Before the desktop asks anybody, the helper checks its parts. A missing part
  ends the start there, with the part's name. `remote-portal.py probe` prints
  the same check as JSON and opens nothing. `remote-portal.py selftest` encodes
  a test picture and needs no display. CI runs both on the packaged app with
  the stock packages (`desktop/scripts/ci-linux-capture.sh`), and the Nix
  package runs them when it is built.
- Whether a Wayland computer says it can show its screen follows that check,
  not the presence of a session bus. The card of a computer that lacks a part
  says so, with the line to run where Loki knows the system's package names
  (`src/lib/remote-capture.ts`).
- A start that fails says which of four things happened: parts are missing,
  the desktop gave no screen, no picture arrived, or the capture stopped. The
  person watching reads the next step for that computer, and the terminal on
  it stays one press away. The host sends fixed words only. Its own text
  never reaches the viewer.
- The helper writes one line per stage to the journal, with the time since it
  started: `portal-session`, `portal-sources`, `portal-start`,
  `pipewire-remote`, `pipeline-playing`, `first-frame`. Loki Desktop then logs
  `portal metadata received`, `first captured frame`, `first-encoded-frame`
  and the ICE states. A slow or failed start can be placed on that line
  without a second try.

## What a computer says it can do

Being on does not mean that every part works. A computer reports each part
with its heartbeat, and its page shows one row per part.

- The report is `ScreenCapability` in `src/lib/screen-report.ts`: whether there
  is a graphical session, whether the screen can be shown (`canShareScreen`,
  with the missing parts when not), whether keyboard and mouse can be used
  (`canControl`, with one fixed word for why not: `system` for macOS and
  Windows, `desktop-input` for a Wayland desktop that offers no input to apps,
  `xdotool` for an X11 desktop without that program), and on Wayland whether
  the desktop still keeps the person's earlier yes (`standing`).
- It is built in one place, `ownScreenCapability` in
  `desktop/src/main/screen-capability.ts`. Loki Desktop sends it, and the
  screen helper writes it to `~/.loki/screen-capability.json` for the agent.
- It is read in one place, `sanitizeScreenCapability`. The server reads the
  heartbeat with it and the agent reads the helper's file with it, so a part
  added to the report cannot be lost between the two.
- A part the computer did not report is left out. It is never filled in with a
  default, and the page then says "Not reported". On Wayland nothing is said
  about keyboard and mouse before the capture helper's first answer, or when
  the helper could not ask the desktop.
- `standing` says only that a permission is kept. The permission itself never
  leaves the computer.
- The rows are `machineReach` in `src/lib/machines/reach.ts`, shown by
  `MachineReach` on the computer's page while it is on: terminal, its screen,
  its keyboard and mouse. A row is ready, not ready with the one thing to do,
  not possible, or not reported. A ready row says what happens at that
  computer when it is used: it asks there first, or it does not ask while the
  computer is unlocked, or Loki does not ask and the desktop asks once more.
- A computer that reports while nothing sent to it arrives has no ready row.
- Where the one thing to do is a line to run, the row carries it apart from
  its sentence (`command`, from `missingPartsSteps`). The page shows it with
  the copy button used elsewhere, and the sentence no longer stands a second
  time beside the page's buttons. `cannotHostReason` still gives both in one
  string, for the list of computers and for a refused request.
- An AI tool reads the same rows. The list of computers
  (`src/lib/machines/fleet-snapshot.ts`, the tool `loki_machines`) carries them
  for each computer that is on, and the line the tool prints says each row
  with its note (`reachLine`). So an agent knows before it asks that a
  question waits at that computer, or what is missing there. The list's own
  word for on is used: it also counts a computer whose live link is up while
  a report is late, which the page shows as off.
- The checks are in `scripts/test/machine-reach.ts`, and in a browser at phone
  and desktop width in `scripts/test/machine-reach-browser.ts`. Its pictures
  are in `docs/walks/2026-12-redesign/R139.1/`.

## Legacy screen path

The old JPEG path is replaced by the new path. Watching while away stays.

The JPEG routes `/api/screen/live`, `/api/screen/frame` and `/api/screen/input`
are removed. `screen_start`, `screen_stop` and `screen_input` are refused.
Watching while away uses the live session, the away setting, the banner, the
45 second expiry and the audit record. Turning the setting off stops that
session at once. `ScreenPane` points at Control.

## Who may open a live session

Only the signed-in owner, as a person (`getPersonSessionUserId`), may open a
live session. A cookie session opened with an agent token is refused. The
host presents the machine key and the token issued with that key. Another
token of the same account cannot take the machine.

The host takes the permission from the server. In view mode the host opens
no input data channel at all. A browser share stays view-only. Signal types
are limited by role. At most 8 live sessions exist for one account. A
`remote_start` older than two minutes is refused, and remote commands are not
retried.

Control does not ask for the shell PIN. The person at the computer has
already said yes in the dialog, or has turned on control while away for that
machine, and the indicator stays visible. The shell PIN stays the gate for a
plain shell.

## Expiry and revocation

A session ends when the viewer leaves, the peer disconnects, the signal
drops, no viewer heartbeat arrives for 45 seconds, or two hours have passed.
If the host cannot reach the server, it stops capture after 45 seconds
without a successful heartbeat. A refused heartbeat stops it at once.

Sign-out, token revocation, removing the machine, and turning off the away
setting for that permission end a live session on that machine. The server
refuses further signals, and the host stops when its next heartbeat is
refused or cannot be sent.

Taking the standing screen permission back
(`POST /api/machines/[id]/screen-share`) stops each live session, then sends
the computer `remote_revoke`: the saved permission is deleted, so the next view
asks again at the computer. Where a headless agent takes the commands and a
helper in the person's desktop session shows the screen, the agent passes the
revoke on to the helper, which ends what it still shows or asks and tells the
server. Before, a session the server no longer knew of (after a restart of the
server) went on being shown there.

## How a request reaches the computer

A request to show a screen, to stop, or to open a terminal is a row in the
command queue. The computer it names polls for it
(`GET /api/control/commands`).

- A poll claims the row on the server and carries it back in its reply. A
  reply that is lost on the way used to leave the row claimed for a 90-second
  lease. Each poller process now names itself and says what it is handling
  (`src/lib/command-poll.ts`). A row claimed for that process which is neither
  answered nor in its hands was lost, and is handed over again on its next
  poll. No other process and no other computer is handed it.
- The bridge tells a computer when a command arrives. That wake ends the rest
  between polls. It never ends a poll that is on its way: doing so was what
  lost the replies, and a screen asked for on 31 Dec 2026 started 94 seconds
  late.
- A question to the person at the computer (may this screen be shown, may it
  be shown while you are away) runs beside the command loop. A terminal asked
  for meanwhile opens at once, and a Stop reaches the question it is for: the
  card closes, and nobody is told of a refusal that never happened.
- A request older than `REMOTE_START_MAX_AGE_MS` starts nothing and asks
  nobody. The server says how old the request is, and the computer judges by
  that, not by its own clock.
- A command that names a computer is claimed by that computer alone. A
  session start that waits for one computer is not changed by a start of the
  same tab on another.
- `scripts/test/command-pickup.ts` measures pickup against the real loop.
  `scripts/test/command-claim-db.ts` checks the claims in a real database.

## Logs

Logs and error messages contain no frames, typed input, keys, pairing codes,
machine keys or tokens. Opening a session writes an audit record: who opened
which machine, when, and with which permission. An unattended view or an
unattended control writes the same kind of record, including that the person
was away. The record does not include screen content.

## Tlonix

This pull request does not make Tlonix a remote-control host. Tlonix keeps
`tlonix.loki` and the agent it already runs. Control on a Tlonix laptop waits
for a later change in `bitbaum/tlonix`: `tlonix-loki.sh` around line 77 must
keep the server-issued machine id and key, the agent pin must move to a
release that can host, and consent must be shown by a process outside
`safety-start`. Until that change, a Tlonix machine can stay on the account
and cannot open a live session.

## Laptop test plan

One laptop test script, added with the implementation, runs the walk. It refuses to
start unless `HOME` is the throwaway directory it created and `LOKI_WEB_URL`
is `http://127.0.0.1` or `http://localhost`. It starts from `env -i` and
passes only the display variables, the throwaway home, and the test database
URL. It overrides `DATABASE_POOL_URL` as well as `DATABASE_URL`. It does not
read the checkout `.env`.

The script:

1. Records `git rev-parse HEAD` and checks out that commit in a fresh
   directory.
2. Quits a running `loki-desktop` of this user, because a second start can
   stop the installed app even with another home.
3. Checks for Node, pnpm, python3, gcc, make, openssl, pg_config, and Postgres with pgvector, and names anything missing. On NixOS or Tlonix it offers to run inside `nix shell --impure --expr` with `postgresql_17.withPackages` and pgvector, plus `pg_config`, `nodejs_22`, `pnpm`, `python3`, `openssl`, `gcc` and `gnumake`. It starts its own Postgres in the throwaway home, on a port other than 5432, creates `loki_remote_test`, creates the pgvector extension, and applies this commit's schema. The database URL names the current user. It does not use the system Postgres.
4. Sets a local `AUTH_SECRET`, `AUTH_TRUST_HOST`, `AUTH_RUNTIME=accountkit`, and seeds a test person with an email and password. pnpm uses a store under the real home's `~/.local/state`.
5. Builds the Nix desktop package when Nix is there, so Wayland control has PyGObject and xdotool, and skips the desktop npm install. Otherwise it builds the Electron app and refuses to start without those programs. Then it builds with `CI=1` and starts `.next/standalone/server.js` bound to `127.0.0.1:3010`, after copying static files and `public`. The server is ready when `/api/health` answers as Loki, including the local 503 that a production start returns when mail or the public URL is unset. `LOKI_WALK_DEVTOOLS=1` opens the desktop debugger on `127.0.0.1:9229` only.
6. Starts the built desktop against that URL, with the throwaway home.
7. Uses a separate browser profile for the approval page.

Each desktop preload is one CommonJS file, `index.js`, `remote.js` and `remote-banner.js`, with no import or export, requiring only `electron`, and with no shared chunk. The preload build marks `electron` external, because `externalizeDepsPlugin` alone left a shared `chunks/electron-*.mjs`. `scripts/check-desktop.sh` fails if that is not true, and opens a sandboxed window to check that `window.lokiDesktop` is an object. Inside Loki Desktop, Terminal, Compute and the tray offer Connect this computer when this install is not paired, and they do not offer Get Loki Desktop. A different HOME does not count as the `loki-agent` service.

The walk then checks: the desktop shows a pairing code; a person approves it;
viewing asks on the laptop; control asks separately; the banner stays
visible; Stop ends the session; a refused control leaves watching on; a
`ck_*` token cannot open or host; an idle session expires; revoking the token
ends the session; an older client that claims without asking to pair gets no
key and no machine row; turning on viewing while away needs the local dialog
and a fresh sign-in, and a web session alone leaves it off; the same is true
for control while away; the indicator shows; turning the setting off stops
the view; re-pairing a chosen machine keeps its id, name, shares and
listings, revokes the old key, and resets the away settings; a view session
opens no input channel.

## Rollback

The same script stops the desktop and the test server first, restores the
previous `HOME`, stops the throwaway Postgres, removes the throwaway home
only when its name starts with `/tmp/loki-remote-home.`, and removes
`/tmp/fc-cmd-*` files created by the test. The real home, the system
Postgres, the installed Loki Desktop, and any production token stay unchanged.

## Session capacity and deployment boundary

One server process must own all remote session routes, including machine
revocation. The session map and signaling event emitter are process-local.
A second worker cannot see the first worker's sessions. Browser cookie
affinity alone cannot route the independent desktop host to the same worker.
Restarting the process ends active sessions. Before enabling multiple workers,
share session ownership, expiry, revocation and ordered signaling across them.
Verify with the viewer and host on different workers and stop the session from
a third worker.

A heartbeat or signal checks the addressed session immediately. A five-second
sweep also expires abandoned sessions when no new requests arrive. Stop drops
queued negotiation data and leaves only a hangup for each peer. A canceled
response, disconnected request, hangup or full response queue releases the
stream listener and timer. The queue admits 96 events including the initial
ready message and up to 80 pending signals.
