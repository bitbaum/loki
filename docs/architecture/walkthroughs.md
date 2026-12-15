# Walkthroughs

A walkthrough shows what a PRD describes, as screens, before any of it is
built. The owner reads it, changes it by commenting, and only then has it
built. Said by G on 15 Dec 2026: changing a mock-up costs one small AI call;
having code written, disliking it and having it written again costs a coding
session each time.

PRD items: compute-continuity R937 to R940.

## What it is

A file beside the PRD: `docs/prd/<slug>/WALKTHROUGH.json`. It holds a title, an
intro and 1 to 20 **paths**. A path is one thing a person comes to do:

| Field | What it says |
|---|---|
| `id` | Stable name. Comments and builds point at it, so it never changes |
| `status` | `live` (a person can do it today), `built-off` (built, switched off), `proposal` (not built) |
| `want` | What the person wants, in their words |
| `steps` | What they do, and why each step is needed. A step that cannot say why is removed |
| `removed` | What was taken away so nobody reads or presses in vain |
| `ask` | The one open decision for the owner |
| `item` | The PRD item it delivers (`R937`). A test fails if the PRD has no such item |
| `phone`, `desktop` | The screen, as data |

A screen is data, not a picture: up to 12 blocks (`title`, `big`, `text`,
`code`, `tabs`, `row`, `button`, `choice`, `switch`, and `card` holding up to 8
of the others). That is what lets a comment change it and lets Loki draw it in
the product's own type and colours. The one definition of the shape is
`src/lib/walkthrough/model.ts`.

## Where each part lives

| Part | Where |
|---|---|
| Shape, limits, tally, "what changed" | `src/lib/walkthrough/model.ts` |
| Reading the file, laying kept changes over it | `src/lib/walkthrough/load.ts` |
| What the model is told; the check on its answer | `src/lib/walkthrough/revise.ts` |
| What an agent is told on "Build this" and "Draw the walkthrough" | `src/lib/walkthrough/prompts.ts` |
| Route | `GET / POST / DELETE /api/v1/projects/:id/walkthrough` |
| Kept changes | table `walkthrough_revisions` (per account, per repository, per PRD, per path) |
| Page | `/projects/:id/walkthrough`, opened from the PRD ("See it as screens") |
| Drawing a screen | `src/components/walkthrough/MockScreen.tsx` |
| Every word on the page | `src/config/walkthrough.ts` |

## How a comment becomes a change

1. The person writes what should be different under a path and presses Change it.
2. The route sends the path and the comment to a model, which returns the whole
   path again with the change made.
3. Nothing a model returns is trusted. The answer is parsed, checked against the
   shape, and its `id`, `status` and `item` are put back, so a revision cannot
   rename what other things point at, mark something as built, or add anything
   the page cannot draw. At most one card may carry emphasis.
4. If nothing changed, nothing is kept and the page says so.
5. Otherwise the revised path is kept as a row in `walkthrough_revisions` and the
   page shows it at once. The newest row for a path is what is shown. Undo
   removes it.

Loki does not write to the repository for a comment. The kept changes are the
account's own layer over the file. They reach the file when the path is built:
"Build this" sends the path as last left, and tells the agent to write that
version into the file in the same change and to set `status` to `live` when it
works.

## Rules

- A read-only member reads; only someone who can change the project comments
  or builds. The demo account cannot change anything.
- 40 comments an hour per account: each is a model call.
- A kept change that no longer fits the shape, or whose path left the file, is
  skipped and never shown broken.
- The file is found the way a PRD is: the private folder first
  (`LOKI_PRD_PRIVATE_ROOT`), then the source mirror on the batch branch.

## Tests

- `scripts/test/walkthrough-model.ts`: every committed walkthrough fits the
  shape and names real PRD items; a revision is pinned and a broken answer is
  refused; the build prompt fits the dispatch limit.
- `scripts/test/walkthrough-browser.ts`: the page at 390 and 1280: the wall's
  counts, the drawing and its box on screen together, a part named in words,
  the changed part outlined, See before, Undo, read-only shows no controls.

## The same for a PRD item

A PRD item changes the same way (R942). Under an item is "Change this item":
a comment returns the item's title and text reworded (`src/lib/prd/revise-item.ts`),
checked, kept in `prd_item_revisions` as the account's own layer, shown at once
with Undo (`POST / DELETE /api/v1/projects/:id/prd/item`). Only the wording can
change this way: the item's ID, phase, tests and stop point stay the file's.
When the item is built, the brief tells the agent to write the agreed wording
into the PRD file. An item also shows the screen of the walkthrough path that
names it (`src/components/walkthrough/ItemScreen.tsx`).

Pointing at one part of a screen (`target` in the walkthrough POST) sends that
part with the comment, and the server keeps the change to that one screen
(`keepToScreen`): a comment on a button cannot rewrite the steps.

## The page: Plan (R952)

The rule this page exists for: no screen is coded before its drawing has the
owner's go. Drawing and changing a drawing cost seconds; code costs a session.

- The page opens as a wall: one card per piece with its phone drawing small,
  its name and its state. Filters are counted from the pieces
  (`src/lib/walkthrough/parts.ts`); one that would show everything is left out.
- A piece opens by its id in the address (`#<id>`), so it can be linked and
  Back works. The drawing scrolls inside its own frame so the box under it is
  always on screen; on a wide screen the pair stays in view while the steps
  scroll.
- The box is the shared composer (`@/components/composer/Composer`, voice on):
  a change can be spoken. Never a second text box.
- A part is named by `partName` ("the “Publish it” button"); `changedPlaces`
  finds what a change touched, which is outlined and said in one line; "See
  before" shows the drawing as it was.
- A comment that answers the piece's question removes the question
  (`REVISE_SYSTEM`).

## Not built

- Sources for every number (R953), drawn beside built (R954), and the PRD list
  and the wall as one set of items (R955).

- Comments from other members of the project (R940).
