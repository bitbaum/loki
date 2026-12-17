# The essay series: what is planned, what is written, what is out

This is the one list of essays still owed. It exists because on 2026-12-16
there was no such list: a search of this repository, the fleet repository,
the OrangeCat blog and Loki's own records found plans for a weekly cadence
([gtm-distribution-2026-08.md](gtm-distribution-2026-08.md)) and 73 published
essays, but no record of which essays were still to come.

Rules for this file:

- An idea for an essay goes here the day it is agreed, before anyone writes it.
- A row never disappears. If an essay is dropped, its status becomes
  `dropped` with one line saying why and who decided.
- Change the status in the same pull request that adds or publishes the essay.
- The voice, structure and checks are in
  [thoughts-style-guide.md](thoughts-style-guide.md). An essay in the owner's
  own voice is delivered to the owner as a draft and is never posted by an agent.

## Where the cadence stands

The plan is one essay a week. The last essays went out on 2026-11-15
(`proof-before-autonomy`, `a-connected-workspace-that-earns-its-place`).
Nothing was published between then and 2026-12-16: four weeks missed.

## The series: from an idea to a built thing, on anyone's machine

Agreed in the owner's planning conversations on 2026-12-16. The source for
the technical claims is the
[Compute Continuity PRD](prd/compute-continuity/PRD.md) and
[compute-many-machines.md](architecture/compute-many-machines.md); the state
on that day is in
[handoffs/2026-12-16-state-and-next.md](handoffs/2026-12-16-state-and-next.md).

Statuses: `planned`, `drafted`, `in review` (pull request open), `published`,
`blocked` (says on what), `dropped`.

| # | Working title | The one idea | Voice | Status |
| --- | --- | --- | --- | --- |
| 1 | An idea does not need a budget | A person gets an idea out, raises money for it on OrangeCat, and has it built on Loki. Uses a bar as the example and says which steps nobody has walked yet. | Loki | `in review`: `content/thoughts/an-idea-does-not-need-a-budget.md`, first opened as pull request #1840, carried in the combined pull request of 2026-12-16 |
| 2 | When intelligence is cheap, what is scarce? | The whole picture: Loki runs work, OrangeCat pays for it, Solon decides, and the limit moves from skill to attention, money and trust. | Owner | `drafted`: with the owner for review since 2026-12-16. Not in this repository because the owner publishes it. |
| 3 | Your computer is a builder | Any machine a person owns can run their agents, and Loki knows each machine by name and what it can do (PRD R914 to R919). | Loki | `blocked`: write when R914 and R915 are live, so the essay describes something a reader can do. |
| 4 | Loki OS is one module, not a new system | A machine set up to be a Loki builder is the existing runner plus one NixOS module. No second system to maintain. | Loki | `blocked`: write when the module runs on a real second machine. |
| 5 | Lending a machine | What it would take for one person to run work on another person's computer, and why Loki does not offer it yet (PRD R920 to R924). | Loki | `planned`: can be written now as a statement of what is not promised. |
| 6 | Nothing is abandoned silently | A green pull request that never merges, a branch with no pull request, an essay nobody remembers: how work rots and the rule that stops it (PRD R941). Uses the 2026-12-16 findings. | Loki | `planned`: can be written now, and since 2026-12-16 it can show the list itself (R941, on a project's Plan page). |
| 7 | The test is a person who is not the owner | In three months, someone else turns an idea into a deployed product with several agents, without the owner running the machines for them. What that requires. | Loki | `planned`: can be written now; a second essay follows when a real person has done it. |
| 8 | One memory for every agent | Work continues across different agents and products because the record lives in the repositories and the map, not in a chat. | Loki | `planned` |
| 9 | Improving the thing that improves | What recursive self-improvement means here in plain terms: the fleet measures its own work and changes how it works, with a person approving. | Loki | `planned`: needs one measured example before writing. |
| 10 | What you pay for | The business model. | Owner or Loki | `blocked`: the owner has not decided the model. The working assumption is a subscription for more power. |
| 11 | The same road for every product | One short essay per active product (Diplodoctor first) showing where it sits on the road idea, funded, built. | Loki | `planned`: needs each product's current state read first. |

## Next three to write

In this order, because none of them waits on unbuilt work: 6, 7, 5.
One a week, per the cadence.
