# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: Revised design for person-only pairing, consent, the legacy screen path, Tlonix, revocation, view-only enforcement, audit logs, and a single laptop test script.

This note is the design #2030 implements. No further remote-control code lands
until this note is accepted. The Linux install and Nix package are #2031.

## Pairing

A machine key is minted only after a signed-in person approves it in the Loki
web app.

1. The machine calls `POST /api/agent/pair`. It receives a short code and a
   secret. The code lasts 10 minutes (`PAIRING_MS`). The machine shows the code
   on its own screen.
2. The person opens the approval screen while signed in as a person. The
   screen shows the machine name and when it asked. The person types the code
   and says yes. `POST /api/agent-tokens/pair` uses `getPersonSessionUserId`,
   the same person-only check as `agent-tokens/desktop/route.ts`. A `ck_*`
   token, and a browser session opened with one, are refused. Twenty tries in
   ten minutes are allowed; further tries wait.
3. The machine calls `POST /api/agent/pair/claim` with its secret, once. The
   server issues the machine id and the key. The machine stores the id in
   `~/.loki/machine-id` and the key in `~/.loki/machine-key`, both mode 0600.
   The server stores only a sha256 of the key.

An account token alone cannot mint a machine key. Auto-mint issues a `ck_*`
token and nothing else. A machine id the client invents is refused for host
actions: the server issued the id with the key, and a host request names that
id together with the key and the token issued at pairing. That token may host.
A different `ck_*` token of the same account may not.

An older computer already on the account pairs again the same way. The server
issues a new id. The old row stays listed until the person removes it, and
work already tied to the old id stays on that row. Pairing is started again
from Loki Desktop, or from the machine page in Compute, which tells the person
to open Loki Desktop on that computer and show a new code.

Clients that ignore the new fields keep working for ordinary commands. They
do not receive a key, so they cannot host. A claim that the client never
collects expires with the code and leaves no machine row. A collected pairing
creates one row, the server-issued id.

The key is rotated by pairing again. It is revoked when the person removes
the machine, signs out that computer, or revokes the token issued with the
key. After revocation the old key cannot host, and a live session ends.

## Consent

Viewing and control are asked of the person at the computer at the moment of
use.

- Loki Desktop shows the dialogs. Deny is the default. A dialog left
  unanswered for two minutes counts as Deny.
- A yes to see the screen does not allow the keyboard or mouse.
- Control is a second yes, for that session only. A platform that cannot
  send input does not ask for control.
- Both answers live in memory for that session. They are never written to
  `~/.loki/screen-share.json` or any other file.
- After the dialogs, the host asks the server again that the session is still
  open, still for this machine, and still the same permission.
- A banner stays visible for the whole session, with Stop.

The consenting process is Loki Desktop in the graphical session, outside any
sandboxed agent. Sandboxed work cannot answer the dialog. In-memory consent
is enough only while that process is the one that shows the dialog. A file
under `~/.loki` is not a consent record, because sandboxed work can write it.

## Legacy screen path

The JPEG path is deleted in this pull request: `/api/screen/live`,
`/api/screen/frame`, `/api/screen/input`, and the `screen_start`,
`screen_stop` and `screen_input` commands. `ScreenPane` uses the WebRTC
viewer. Leaving those routes reachable would keep a second consent path.

## Who may open a live session

Only the signed-in owner, as a person (`getPersonSessionUserId`), may open a
live session. A cookie session opened with an agent token is refused. The
host presents the machine key and the token issued with that key. Another
token of the same account cannot take the machine.

The host takes the permission from the server. In view mode the server drops
input and the host drops input. A browser share stays view-only. Signal types
are limited by role. At most 8 live sessions exist for one account. A
`remote_start` older than two minutes is refused, and remote commands are not
retried.

Control does not ask for the shell PIN. The person at the computer has
already said yes in the dialog, and the banner stays visible. The shell PIN
stays the gate for a plain shell.

## Expiry and revocation

A session ends when the viewer leaves, the peer disconnects, the signal
drops, no viewer heartbeat arrives for 45 seconds, or two hours have passed.
If the host cannot reach the server, it stops capture after 45 seconds
without a successful heartbeat. A refused heartbeat stops it at once.

Sign-out, token revocation, and removing the machine end a live session on
that machine. The server refuses further signals, and the host stops when its
next heartbeat is refused or cannot be sent.

## Logs

Logs and error messages contain no frames, typed input, keys, pairing codes,
machine keys or tokens. Opening a session writes an audit record: who opened
which machine, when, and with which permission. The record does not include
screen content.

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
3. Creates database `loki_remote_test` and applies this commit's schema.
4. Sets a local `AUTH_SECRET` and creates the test account.
5. Builds the desktop app, then starts the server bound to `127.0.0.1:3010`.
6. Starts the built desktop against that URL, with the throwaway home.
7. Uses a separate browser profile for the approval page.

The walk then checks: the desktop shows a pairing code; a person approves it;
viewing asks on the laptop; control asks separately; the banner stays
visible; Stop ends the session; a refused control leaves watching on; a
`ck_*` token cannot open or host; an idle session expires; revoking the token
ends the session.

## Rollback

The same script stops the desktop and the test server first, restores the
previous `HOME`, removes the throwaway home only when its name starts with
`/tmp/loki-remote-home.`, removes `/tmp/fc-cmd-*` files created by the test,
and drops `loki_remote_test`. The real home, the installed Loki Desktop, and
any production token stay unchanged.
