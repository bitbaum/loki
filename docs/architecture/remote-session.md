# Remote view and control of a machine

created_date: 2026-12-29
last_modified_date: 2026-12-29
last_modified_summary: Design note for pairing, consent, session opening, expiry, and a laptop test that never sends a production token to a test server.

This note is the design #2030 implements. The earlier patches on that pull
request are not the design.

## Pairing

A machine key is minted only after the signed-in person approves it in the
Loki web app.

1. The machine asks Loki for a short code and shows that code on its own
   screen.
2. The person, signed in as a person in the Loki web app, types the code and
   says yes.
3. The machine collects the key once, with the secret it was given with the
   code.

An account token alone cannot mint a machine key. `POST /api/agent/pair/key`
and auto-mint do not issue one. A machine id the client invents is refused:
the server issues the id with the key, and a host action names that id
together with the key. An older computer already on the account pairs the
same way. It does not keep a self-chosen id.

## Consent

Viewing and control are asked of the person at the computer at the moment of
use. Each ask is an OS or app dialog, and a banner stays visible for the
whole session, with Stop.

- A yes to see the screen does not allow the keyboard or mouse.
- Control is a second yes, for that session only.
- Both answers live in memory for that session. They are never written to
  `~/.loki/screen-share.json` or any other file that sandboxed work can write.
- Stop, the end of the session, or the person leaving ends both.

The older JPEG screen path (`/api/screen/live`, `screen_start`) is removed
from the live Control page, or it uses the same person-only open, the same
in-memory consent, the same banner, and the same expiry. A token session
cannot watch.

## Who may open a live session

Only the signed-in owner, as a person, may open a live session. A cookie
session opened with an agent token is refused. A `ck_*` token cannot open,
watch, or host. The host must present the machine key issued at pairing, and
the token issued with that key. Another token of the same account cannot
take the machine.

## Expiry

A session ends when the viewer leaves, the signal drops, no viewer heartbeat
arrives for 45 seconds, or two hours have passed. The host stops locally when
its heartbeat is refused. Stop on the banner ends capture at once.

## Laptop test plan

Never send a production token to a test server. Never reuse the installed
app's home folder.

Named test server: `loki-remote-test`, a local Next.js server of this branch
with its own database `loki_remote_test`, not the production database and not
the laptop's saved Loki sign-in.

Pin the commit under test:

```bash
git rev-parse HEAD
```

Prepare a throwaway home, and keep the real one untouched:

```bash
export LOKI_TEST_HOME="$(mktemp -d /tmp/loki-remote-home.XXXXXX)"
export HOME="$LOKI_TEST_HOME"
export XDG_CONFIG_HOME="$LOKI_TEST_HOME/.config"
export XDG_DATA_HOME="$LOKI_TEST_HOME/.local/share"
export XDG_CACHE_HOME="$LOKI_TEST_HOME/.cache"
mkdir -p "$XDG_CONFIG_HOME" "$XDG_DATA_HOME" "$XDG_CACHE_HOME"
```

Start the test database and server. Use a database URL that is not
production:

```bash
export DATABASE_URL="postgres://loki@127.0.0.1:5432/loki_remote_test"
export LOKI_WEB_URL="http://127.0.0.1:3010"
# apply this branch's migrations to loki_remote_test only
pnpm exec next dev --port 3010
```

On the laptop, with the throwaway home still exported, start this branch's
desktop against that server only:

```bash
LOKI_WEB_URL="$LOKI_WEB_URL" desktop/node_modules/.bin/electron desktop
```

Then:

1. The desktop shows a pairing code. It does not read `~/.config/loki` from
   the real home.
2. In a browser, sign in to `http://127.0.0.1:3010` as the test account, type
   the code, and say yes.
3. Open Control for that machine. On the laptop, say yes to see the screen.
   A second dialog asks for keyboard and mouse.
4. Confirm the banner is visible, Stop ends the session, and a refused
   control leaves watching on.

## Rollback

```bash
# stop the desktop and the test server started above
rm -rf "$LOKI_TEST_HOME"
unset HOME XDG_CONFIG_HOME XDG_DATA_HOME XDG_CACHE_HOME LOKI_WEB_URL LOKI_TEST_HOME
dropdb loki_remote_test
```

The real home, the installed Loki Desktop, and any production token are
unchanged, because the test never pointed at them.

## What this pull request does not include

The one-line Linux install, the download page, the Nix package, and the Nix
CI job are a separate pull request from `main`.
