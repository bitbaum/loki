# R5.4 and R5.7: create a PRD in Loki, and change one

Built 11 Dec 2026, about 09:00 Europe/Zurich, against PRD 5.13.

## What is there

- **"Create a PRD"** on a project's PRD tab when it has none (PRD 9A.2, the
  flow's step 1). Offered to someone who may start work on the project; a
  reader is offered nothing.
- **The form**: what the PRD is for, and the person's own words. It says
  before the button what will happen: a session writes it, it arrives as a
  draft pull request, nothing is merged and nothing is built.
- **"Change the PRD"** on a PRD's page, and **"Change this section"** in the
  reader, which carries the section being read (R5.7).
- **What is sent** (`src/lib/prd/create.ts`, pure): the person's words
  verbatim with the time they were said; the instruction to keep them so and
  that they win over the PRD; read what exists first and ask only what that
  does not answer; do not wait, mark what was assumed "proposed", put open
  questions in the decisions table with a recommendation; the shape the PRD
  page reads; a draft pull request with only the PRD's files, not merged.
  A change makes a new version, keeps the earlier file under `versions/`,
  and adds a line to `PRD-CHANGES.md`.

## How it is done, and why

Loki does not write the PRD with a model of its own. It starts a session in
the project's tab, on the AI tool the person uses there, the same road an
item's build takes. Three reasons:

1. A PRD is only as good as what its writer read. A session is in the
   repository and can read the code, the standing rules and the design
   system; a chat turn cannot.
2. It costs nothing new: it runs on the person's own sign-in or key.
3. Nothing writes into a PRD except through a pull request (PRD 9A.1), and a
   session already ships that way.

The stated shape is checked: a test writes a PRD to that shape and reads it
with the page's own parser, and it comes back with its version, items and
decisions and no problem reported.

## Different from the PRD, and not built

- **The conversation is in the Terminal**, not in a chat on the PRD tab. The
  session asks its questions there, and the person answers there. The PRD's
  "interview" (`project-interview.ts`) is not used.
- **Choosing the AI model for one PRD or one change (R5.7) is not built.**
  The session runs on the tool and model the project is set to. The steer
  route takes a model, so this needs a list of what the person's machine
  offers per tool, shown in the form.
- **"Any text" (R5.7)**: only PRDs. Other texts are not offered this.
- **Versions and the difference on the PRD page (9A.2 point 9)**: the
  session keeps versions as files; the page does not yet list them or show
  what changed.
- **Review passes as separate sessions, mockups per page with a not-drawn
  list, phase briefs (9A.2 build order 3 to 5)**: not built. The instruction
  asks for the item index; it does not ask for mockups.
- **Starting from Ask Loki** ("write a PRD for Heidi's checkout"): not built.
- **Not seen working end to end.** No session was started from this form:
  that would run an AI tool on a real project. What is tested is the form,
  what it sends, and that the stated shape is one the page reads.

## Evidence

- `scripts/test/prd-create.ts`: what is sent, the words verbatim, it fits
  the steer route's limit at the longest input, and the stated shape parses.
- `scripts/test/prd-compose-browser.ts`: the empty tab's button and who is
  offered it, the form at 390 and 1280 in both themes, what the browser
  sends, the change form from a section.
- Pictures: `create-*.png`, `create-sent-*.png`, `change-*.png`.
