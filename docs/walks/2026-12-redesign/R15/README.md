# R15 — Settings

created_date: 2026-12-14
last_modified_date: 2026-12-21
last_modified_summary: You now also holds how to put Loki on the home screen, beside Notifications.

State: **started**. The seven sections are built. The new screens inside them
(Team and plan against the plan models, You › Your data, the Admin rows) are
not.

## Built

- **Seven sections, in the PRD's order** (section 4): You · Notifications · AI
  tools and models · Projects and automation · Team and plan · Developer ·
  Admin. There were twelve. What each old section held is a part of a new
  one, under its own heading:

  | Section | Holds |
  |---|---|
  | You | Profile, Sign-in (was Account), Look (was Appearance), Voice, Location, Your PIN and your data (was Privacy), and how to put Loki on the home screen |
  | Notifications | as before, including how to put Loki on the home screen |
  | AI tools and models | what is left, your own models, the AI tool builds run on, and "AI tools on your machines" (was Agent: the tools on each machine and the order they are tried in) |
  | Projects and automation | every project and your limit, and "What runs by itself" |
  | Team and plan | the people you work with, and "Plan and payments" (was Billing) |
  | Developer | Loki Desktop and tokens |
  | Admin | the server's own AI counters. The operator's only: nobody else is shown it, and its address opens nothing of it for them |

- **Every old address still opens**: `#account`, `#privacy`, `#location`,
  `#appearance`, `#agent`, `#byok`, `#autopilot`, `#billing`, `#tokens` and
  the rest open the section they are in now and bring their part into view.
- On a phone the seven are a list, each a row that opens it; no line of the
  list is cut off at 390.

Test and pictures: `settings-sections-browser` (the seven for the operator,
six for anyone else; which panel sits where; eleven old addresses; the phone
list), `settings-you-1280-dark.png`, `settings-list-390-dark.png`. The panels
are stood in for by their names in this test: it checks where each sits.

## Built 14 Dec: the 30 days before an account is deleted (PRD 6.12)

Deleting now schedules (`users.deletion_scheduled_at`, migration 0150): the
person is signed out at once (every session reads as signed out while it is
set), Loki Desktop's tokens are revoked, and signing in again undoes it. The
daily `purge-retention` cron deletes accounts 30 days after the request. Seen
in the running app against a scratch database: schedule from Settings, signed
out, account row kept; sign in, cleared; schedule from the database while a
browser was signed in, next page load went to sign-in. `account-deletion-db`
tests the rules and the purge (30 days over: deleted; 29: kept; never asked:
untouched). The privacy page says it.

Still not done of 6.12: their sites going offline and their vendor sign-ins
in Loki Cloud being removed at the request (only Desktop is), the payment
records kept as the law requires (the purge deletes what the existing
account deletion deletes), and the test that nothing but those remains.

## Not built

- **Team and plan** to its sheets (`k-usage-*`, `k-pass-*`, `k-team-*`):
  usage from Loki as a meter, Cloud hours, seats and roles. The models they
  read are not live (Part II S3 to S4); the PRD says to show "Not live yet"
  until they are.
- **You › Your data** as 6.12 describes it. What exists today, under You:
  downloading everything Loki stores about the account as one file ("Your PIN
  and your data"), and deleting the account after typing its email or
  username ("Sign-in"). Deleting is at once and for good. Not built: the 30
  days in which signing in undoes it, the sites going offline and Loki
  Desktop disconnecting first, the kept payment records, and the test that
  nothing else of the account remains.
- **Admin**: the sign-ups switch (it is the server's setting today). The
  "Open Business" row is there (R16).
- **AI tools and models** redrawn from the current truth (each tool per
  machine with its last real answer and what pays is on Machines, R12;
  retiring the `gemini` entry for Antigravity is not done here).
- Notification defaults for a new account (6.11), checked in part: the
  digest email is off by default, as 6.11 says. Offering Web Push and
  Telegram at onboarding's last step, and "at most one a day" for "a session
  needs you" by email, were not checked. The Private area's landing is not
  built.

## Repaired after the first look at the running app (11 Dec)

With seven sections, "You" is on the page from the first load, and it holds
the Location part, which used to be drawn only after a tap. That part read
the browser's list of time zones and the device's own zone while rendering;
the server's answers differ, so on every visit to Settings React threw the
server-drawn page away and drew it again. No test saw it: the staged
component is drawn in the browser only. The Location part now gets both
after its first render. Found and checked in the running app at four widths
(`../R18-preview/README.md`).
