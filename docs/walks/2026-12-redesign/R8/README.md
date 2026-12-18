# R8 — Inbox with the morning brief

State: **partly**. The brief and the list of decisions are built and tested.
The Inbox's count is one number in the list, the navigation and the brief.
The redirects of the pages it absorbs and the same count on the old Today page
are not. The bell shows the Inbox's count since 11 Dec. The decision panel
beside the list is built (14 Dec, below).

## Built

- **The morning brief** (`MorningBrief`, `GET /api/v1/brief`,
  `src/lib/inbox/morning-brief.ts`): up to four lines, each one sentence, each
  opening where you act. Overnight (20:00 to 08:00, the owner's zone), Needs
  you, Being built, Machines. A line with no data is left out. "Hide until
  tomorrow" hides it for the day on that device.
- **The list** (`InboxList`, `GET /api/v1/inbox`, `src/lib/inbox/list.ts`):
  every decision that waits, one line each: who, what, how long ago, the one
  thing to do. Groups in a fixed order: Approvals, Visitor reports, Failed
  runs, Suggested fixes, Studio requests. The last two weeks first; older
  items apart and said to be old. Nothing is copied into a new table: an item
  is read from where it lives and opens there.
- States: loading; nothing needs you; could not be read (it never says
  "empty" for a group it could not read).

## Where a line opens

A visitor report or a suggested fix opens on the Feedback page, on its
project, with that report's sheet open (`/feedback?project=…&focus=<id>`; the
page now reads `focus`). An earlier commit of this build linked them to
`/feedback/<id>`, which no page answers; `links-are-real-pages` now checks
every link the list, the brief, search and Activity build against the list of
real pages.

## A machine that crossed a limit

Besides the brief's Machines line and the machine's own card, a machine that
needs attention now (a disk past its limit, a job that keeps failing) is one
line in the Inbox, in a last group "Machines": its most pressing need, the
time of the reading, and "Open" to Machines (PRD 7.3.1 point 4). What is
merely worth knowing makes no line.

## Sent by you

What a person reported themselves is not a decision that waits for them. It
keeps its own list (`/my-feedback`), one tap from the foot of the Inbox's
list ("Sent by you").

## One count

The Inbox has one number: the lines in its list, each one decision. The
list's first line says it ("12 decisions wait for you"), the badge beside
Inbox in the sidebar and on the phone bar's Inbox tab shows it
(`useInboxCount`, one read for both), and the brief's "Needs you" line is the
list's first item and "N more below".

This is **not yet** the PRD's "one count everywhere from `lib/needs-you.ts`":

- The old front door (Today, still reachable) says "N things need you" from
  `lib/needs-you.ts`, which also counts flagged projects and alerts. Those
  have no line in the Inbox, so the two numbers can differ. The Inbox does
  not use that phrase (the existing guard `needs-you-one-owner` allows it in
  one place only; an earlier commit of this build broke that guard and this
  one repairs it).
- (Done 11 Dec: the bell is the Inbox's count and opens on its first lines,
  as the sheets `u-bell-*` draw it; see `../R7/README.md`.)

**Done 14 Dec:** flagged projects and blocked agents ("Projects that need
you") and the alerts meant for the person ("Alerts", the urgent ones with a red
dot) are lines in the Inbox now, so its one count includes what only the old
front door counted. The rule that decides which projects need you moved out of
the Today page into `lib/needs-you-projects.ts` and both read it. Seen in the
running app on a scratch database: a project with a reported broken feature and
an urgent alert gave "2 decisions wait for you", "2 need you" in the top bar and
the bell (`inbox-projects-alerts-1280-dark.png`).

To finish: redirect `/today` once the Private area's landing shows the calendar,
commitments, habits and check-ins (decided 14 Dec), and make `lib/needs-you.ts`
read the Inbox's list.

## The PRD's acceptance

| Acceptance | Covered by |
|---|---|
| No session producing output: "Nothing is being built right now" and the check time | `morning-brief` |
| One working session: its project, AI tool and machine by its real name | `morning-brief` |
| The brief never shows a line that has no data | `morning-brief` |

Also: `inbox-list` (groups, order, ages, one count), `inbox-load-db` (the
loader against a scratch database: a visitor's report, failed runs after a
success, an old item; nothing for a stranger), `morning-brief-browser` and
`inbox-list-browser` (pictures here: `brief-*.png`, `inbox-list-*.png`,
`inbox-empty-390-dark.png`).

## Different from the sheet, with the reason

- "Overnight" says what the run ledger holds ("Loki finished 5 runs: 4 done,
  1 failed"). The sheet's sentence ("checked the live pages and filed 2
  suggested fixes. Claude answered again at 07:20") mixes sources that are
  not one reading yet.
- "Needs you" is the Inbox's first line and how many more there are. Its
  number is the one count the list, the badges and the bell show.
- **No "Test items hidden" switch.** Nothing in the data marks an item as a
  test, so there is nothing to hide. It needs a flag on the item first.
- A suggested fix is what a software agent filed with its own seat. What
  Loki's own review files is built without asking, so it is not a decision
  and is not listed.
- On a phone the decision opens on the page that already decides it (the
  report's page, Approvals, the Terminal). From 1024 px wide a line opens a
  panel beside the list instead: the whole text, why Loki asks, and for an
  approval Approve and Decline right there (seen in the running app 14 Dec;
  Decline was written to the database). A report, a fix or a failed run has
  one button that opens where it is decided; deciding those in the panel is
  not built.

## Not built

- The decision panel (what Loki saw, where, what it would change, Approve).
- `/today`, `/approvals`, `/suggestions`, `/my-feedback` still have their own
  pages; they redirect once the Inbox does what each did. "Sent by you".
- What Home held (projects, the field to start work) is still on this page,
  under the list, until Projects takes it (R9).
- Standing approvals moving to Settings.
