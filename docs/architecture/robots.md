---
created_date: 2026-12-15
last_modified_date: 2026-12-22
last_modified_summary: Robots leave the main menu until there is a fleet to run; they are opened from Compute.
---

# Robots

**Status:** decided with G on 15 Dec 2026. Step 0 (the names and the place)
ships with this document. Everything after it is the order of work, each step
usable on its own.

**Changed on 22 Dec 2026 (R134):** with two vacuums in it, Robots does not
belong in the main menu. `/robots` stays a page of its own with its own data
and rules, and is opened from Compute. The menu item can return when there is
a fleet to run.

## The one sentence

**Compute** is where software runs. **Robots** is where software moves
things in a room. Loki is where a person runs, books, rents, buys and sells
physical robots, under the same approvals, queues, handoff and override it
already gives its agents.

## Why its own place

Machines held two different things: computers and graphics cards, which a
mistake costs money and time, and robots, which a mistake can hurt someone
with or damage someone's home. One page made them look the same.

- **Compute** (`/compute`, was `/machines`): Loki Cloud, your computers,
  servers you rent, graphics cards. The model in
  `docs/architecture/machines-and-engines.md` is unchanged. A single computer
  is still called a machine.
- **Robots** (`/robots`): physical machines with their own rules for safety,
  privacy and liability. It is a place of the sidebar beside Compute, and it
  is no longer behind the private-zone PIN, because a fleet you rent out is
  not a diary.

The bet is G's: once robots are everywhere, the software that runs, rents and
insures them will already have an owner. We build that software now, on
robots a household already has, so it works before the expensive ones arrive.

**Undo:** the names are one table each (`src/messages/en.json`,
`src/config/navigation.ts`). `/machines` redirects permanently to `/compute`.
Putting Robots back behind the PIN means moving one item into the `private`
section and the page folder back into `(private)`.

## What exists today

- A robot is an `entities` row of type `robot` (`src/config/actors.ts`), with
  a class (vacuum, humanoid, drone, industrial, vehicle, companion, other),
  make and model, and three listing flags: bookable, rentable, sellable.
- The rule that keeps people and robots apart is in that same file: a person
  can be asked and can say no, a robot is listed and booked. "Assign this
  robot to Jane" and "rent Jane" are both impossible by construction.
- A listing is an OrangeCat asset (`ROBOT_CLASS_TO_OC_ASSET`). Checkout lives
  in OrangeCat and never in Loki.
- `/robots` lists them and `/robots/[id]` is the profile. "Add robot" can
  create the owner's two vacuums (`DEFAULT_VACUUMS`).
- Nothing talks to a real robot yet. Step 1 adds that.

## The model

| Thing | What it is | Where it lives |
|---|---|---|
| Robot | one physical machine and its profile | `entities` (type `robot`), today |
| Bridge | how Loki reaches it: a program on the owner's own network | Loki Desktop or the headless runner, step 1 |
| Envelope | what the robot may do without asking: rooms, hours, who | per robot, step 2 |
| Job | one thing to do ("clean the kitchen"), started by a person, a schedule or Loki's chat | step 3 |
| Booking | someone else's time slot on your robot, approved by you | step 4 |
| Listing | the offer to rent or sell, as an OrangeCat asset | today as flags; live in step 5 |

## Infrastructure

**The robot never talks to Loki's cloud, and Loki's cloud never talks to the
robot.** A bridge runs on the owner's own network, on Loki Desktop or the
headless runner (`scripts/box-runner.ts`) already there for Compute. It opens
the connection outward, the same way runner presence does
(`docs/architecture/connection-presence.md`), so no port is opened in
anyone's home.

The bridge speaks to the robot locally, in this order of preference:

1. **Matter.** Matter 1.2 added a standard robot vacuum device type
   (`0x0074`: run mode, clean mode, operational state, and service areas for
   rooms). Certified Roborock and Dreame models exist, so one connector
   covers many brands and needs no vendor account.
2. **Home Assistant**, for owners who already run it: its local API already
   knows the vacuum, and a Matter bridge for Home Assistant can expose it
   as above.
3. **Valetudo**, for rooted vacuums: a local REST and MQTT interface with
   no cloud at all.
4. A vendor's cloud API, only when nothing local exists, and marked as such
   on the robot's page ("reaches it through Roborock's servers").

What flows where:

- **Commands** go person → Loki → approval when the envelope requires it →
  the bridge → the robot. Every command is one row in the robot's log: who,
  what, when, and the result.
- **State** goes robot → bridge → Loki: online, docked, cleaning, stuck,
  battery, current room, error. It is a short-lived snapshot, like Compute's
  runtime snapshots.
- **Maps and camera images stay on the bridge.** A vacuum's map is the floor
  plan of a home. Loki shows the map to the owner only, fetched live from the
  bridge, and never stores or shares it. A renter sees room names, never the
  map.

## Safety

The rules scale with what a mistake can cost, as Loki's shipping gates
already do:

| Level | What | Who may | Gate |
|---|---|---|---|
| 0 | Read state | owner, and people the owner shares with | none |
| 1 | Start, pause, send to dock, within the envelope | owner | none |
| 2 | Anything outside the envelope (another room, night hours) | owner | one confirmation |
| 3 | Someone other than the owner starts it (a booking or rental) | renter | owner approves each booking; the envelope cannot be widened for them |
| 4 | Robots that can hurt a person (arms, humanoids, outdoor vehicles) | — | **not built** until levels 0–3 have run for months; a written plan first |

And, always:

- **Stop wins.** One tap stops the robot from any screen, for anyone allowed
  to see it, and a stop never waits for an approval. The robot's own button
  and app beat Loki.
- **Lost connection means dock.** If the bridge loses Loki, or Loki loses the
  bridge, during a job, the job ends and the robot returns to its dock.
- **No-go zones belong to the robot.** Loki reads and respects them but never
  removes one remotely.
- **Rate limits.** A robot accepts a few commands a minute, so a stuck loop
  in an agent cannot drive it back and forth.
- **An agent asks.** Loki's chat may *propose* a job ("the kitchen was last
  cleaned on Monday, start now?"). Starting it goes through the approval
  queue unless the owner turned on autopilot for that robot and that
  envelope.

## Liability

Renting a robot means one question has to be answered before money moves:
**who is responsible when it breaks something?** The facts we are building
against:

- The EU's new Product Liability Directive (2024/2853) treats software as a
  product, including software delivered as a service. It applies to
  products placed on the market from **9 December 2026**. Software that
  controls a robot can be a defective product in its own right.
- The EU Machinery Regulation (2023/1230) applies from **20 January 2027**.
  It explicitly covers autonomous mobile machinery and adds AI safety
  components to its high-risk list. Loki does not make machines, but a
  "substantial modification" of one can make whoever modified it its
  manufacturer, so Loki only ever uses the controls a robot already exposes.
- Switzerland is outside the EU. Its machinery ordinance has so far
  tracked EU machinery law, but how it treats software and rentals is to
  be confirmed with a lawyer before step 5, not assumed.

What that means for the product:

1. Loki never changes firmware, never removes a safety limit, and never
   sends a command the robot's own app could not send.
2. Renting goes live only with written rental terms that name the owner as
   the operator of record, cover damage, and say what the renter may do.
   Those terms, and insurance, are G's decisions (legal and money). They
   gate step 5, and nothing before it.
3. The robot's log is the evidence: every command, its source and its
   approval, kept for as long as the rental terms require.

## The screens

- **Robots** (`/robots`): one row per robot showing its class, an honest
  status dot (online, working, stuck, offline, never connected), where it
  is, and its next job. Searching and "Add robot" stay as they are.
- **Robot** (`/robots/[id]`): the state line, a large **Stop**, then Start,
  Pause and Dock; the envelope (rooms, hours, who); its schedule; its log;
  and, at the end, "Offer it": bookable, rentable, sellable.
- **Add a robot**: pick the class, then how Loki reaches it (a Matter
  pairing code, Home Assistant, a Valetudo address, or "profile only, no
  connection"). The robot appears with its real status within a minute,
  or the page says what to check.
- **Bookings** (step 4): requests waiting for your yes, and your own
  bookings on other people's robots. They arrive through the same Inbox as
  every approval.
- **Rent a robot** (step 5): robots others offer, read from OrangeCat's
  robot assets, near you first.

Each screen is built on the shared parts (`docs/development/design-reset-2026-10.md`)
and walked at 390 and 1280 px before it ships.

## The order of work

The proof of concept is G's two robot vacuums, the ones `DEFAULT_VACUUMS`
already names.

0. **The place** (this change): Compute and Robots are two places; Robots
   leaves the PIN. ✅
1. **See it.** A bridge in Loki Desktop and the headless runner finds the
   vacuums (Matter first, Home Assistant second), and `/robots` shows their
   real state. Read only. Needs from G: each vacuum's make and model, filled
   in on its profile.
2. **Move it.** Start, Pause, Dock and Stop from the robot's page, with the
   log and the envelope. Level 0–2 only.
3. **Ask for it.** "Clean the kitchen" in Loki's chat becomes a job through
   the approval queue; a schedule ("weekdays at 10") runs it on its own.
   This is the moment the article can be written.
4. **Lend it.** A second account (a friend, a neighbour) books a slot. G
   approves it, the robot runs inside its envelope, and the renter sees
   rooms and status, never the map. Still no money.
5. **Rent it.** The rentable flag publishes an OrangeCat asset, and a
   booking is paid through OrangeCat checkout. Gated on the rental terms
   and insurance above.
6. **More kinds.** A lawn mower or a pool robot is a new class and a
   connector, not a redesign. Arms and humanoids wait for level 4's written
   plan.

## The article

One article for `/thoughts`, written after step 3 works on a real vacuum,
because its claims must be true when it is published
(`docs/thoughts-style-guide.md`):

- **Working title:** "Renting a robot should be as safe as renting a
  room."
- **In simple terms:** Loki already lets AI agents build software on your
  behalf, with your approval for anything that matters. The same control
  room now runs physical robots, starting with two robot vacuums:
  what each one is doing, one tap to stop it, and a way to lend it to
  someone without lending them your floor plan.
- **Under the hood:** the bridge and why the robot never talks to the
  cloud; Matter's robot vacuum type; the safety levels table; stop wins and
  lost connection means dock; why maps never leave the home; the two EU
  laws and what they make us do.
- **Visuals:** the bridge diagram (robot ↔ bridge ↔ Loki, with the arrows
  pointing outward), the safety levels table, and a screenshot of the
  robot's page with the vacuum running.
- **The door:** add your own robot, build a connector (`git commit -s`), or
  offer yours for rent once step 5 is live.
