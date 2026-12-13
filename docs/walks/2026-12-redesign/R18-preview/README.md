# A first look at the running app (a preview, not R18)

On 11 Dec 2026, 03:30 to 03:58 Europe/Zurich, the app was started from
this branch for the first time outside the server it was begun on, and its
main screens were opened in a browser. This is **not** the walk of R18: that
is on the release build, with the release's own rules. It is what R18 will
find less of.

## How it was run

- `next dev` from the branch, on its own port, on the laptop.
- Against a **scratch database** made for this build (the four fixture
  people of R4.1, one project, two runs). Not G's development database and
  not production.
- Every key in the laptop's settings blanked for that process (AI, mail,
  GitHub, push), so nothing outside was called and nothing was spent. The
  session cookie was made the way the repository's own audit makes it.
- Signed in as the fixture owner, who was made the operator for that process
  only, so the owner's pages could be seen.
- The repository's page audit (`scripts/test/responsive-audit.mjs`) on
  eleven pages at 320, 390, 768 and 1440 px: sideways scroll, tap targets,
  cut words and sentences, page errors. Then pictures after each page had
  loaded.

## What it found, and what was done

| Found | Where it came from | Done |
|---|---|---|
| **The app could not start at all** here: `next.config.ts` named one server's home folder as the build's root | The first session's commit of 10 Dec | Restored; a guard reads the config for any machine's path (`next-config-root`). The dev root for a worktree with linked `node_modules` is worked out, in development only |
| **Settings threw its server-drawn page away on every visit** (a hydration error at every width) | This build's seven sections (R15): the Location part, drawn only after a tap before, is now on the page from the first load, and it read the browser's time zones and the device's zone while rendering; the server's answers differ | The Location part gets both after the first render (`LocationSettings`). The audit is clean at all four widths |
| On a phone **the Machines page's title read "Machi…"** | This build (R12): the header held a full "Add a machine" button | The shared header action: a round "+" in the top bar on a phone, a pill with its words from 768 px |
| On a phone, **sentences cut off with "…"**: the empty computer row on Machines ("Let Loki work with the files and apps on your lapt…"), and each line of "What Loki did by itself" in Activity | This build (R12, R13) | Both wrap and are read whole |
| **"resumed on claude on Loki Cloud"**: the watchdog's sentences used the AI tool's stored id | This build (R0.5 part 2) | They use its name, "Claude Code" (`prd-build/tool-name`) |
| Activity filed the first hour of each day under "Yesterday" | `main` (see the status list) | Fixed with R13 |

## What it showed working

Pictures in this folder, each taken after the page had loaded, dark, at 390
px unless named otherwise:

- `inbox-390.png`, `inbox-1280.png`: the morning brief with its four lines,
  the one count on the Inbox tab and in the top bar, the list in its groups.
- `projects-390.png`; `projects-id-390.png`: a project with its seven tabs;
  `projects-id-prd-390.png`: "No PRD yet" for a project that has none;
  `projects-id-sessions-390.png`.
- `machines-390.png`, `machines-1280.png`.
- `activity-390.png`: what Loki did by itself, the filters.
- `settings-390.png` (the list of sections), `settings-1280.png`,
  `settings-ai-390.png`.
- `admin-390.png`, `admin-1280.png`: Business, for the owner.
- `terminal-390.png`.
- Signed out: `root-signed-out-390.png`, `sign-in-signed-out-390.png`,
  `waitlist-signed-out-390.png`, `pricing-signed-out-390.png`.

No page scrolled sideways at any width. No page but Settings had an error of
its own.

## A second look: every signed-in page (04:32 to 05:10)

After the fixes above were pushed, the app was started again the same way
and each signed-in page that the repository's audit lists was opened once at
390 px, dark, as the fixture owner. **34 of the 35 opened with no error of
their own and no sideways scroll**, among them Inbox, Projects, Machines,
Activity, Settings, Business, the Terminal, Today, Approvals, Feedback,
Models, Memory and its siblings (People, Money, Habits, Events, Goals) and
the import pages. So the Settings error was the only one of its kind on the
signed-in side. The one left, `/control/new-from-scratch`, moves on to
another page by itself before it can be measured.

**The public pages were not swept.** The first attempt stopped on `/change`:
the page answered, and then the browser gave no reply for eight minutes,
with the laptop at load 10 to 19. Whether that is the page or the load is
not known; it is not this build's page and it was not looked into. The
server was stopped at 05:10 because the laptop was at load 19 and 5.3 GB of
free disk (the build output of a dev server grows to over 2 GB; it was
removed). Four public pages had been opened in the first look.

## Seen and left as it is

- The sidebar still lists Approvals, Today and Suggestions: their pages stay
  until the Inbox does what each did (R2, R8).
- The bell said 1 where the Inbox said 3: it counted notices. Fixed after
  this look: the bell is the Inbox's count, as its sheet draws it (R7).
- The page asks the production bridge for live updates even from a dev
  server, and the browser refuses it. Not this build's; noted for whoever
  owns the bridge.
- The audit reports the shared header action's hidden label as "clipped
  text" on every page that has one. The label is hidden on purpose and read
  aloud; the audit's rule could skip it.
- `/inbox` did not finish loading within the audit's wait at two widths on
  the first pass, with the laptop at load 9 to 10; it loaded in the second
  pass and for the pictures.

## What this was not

Not the release build, not production data, not the whole app (eleven pages
of about ninety), not light mode, not a first-time visitor's journey through
sign-in (sign-ups are paused; the waitlist page was only opened). The
Terminal was opened but no session was run.
