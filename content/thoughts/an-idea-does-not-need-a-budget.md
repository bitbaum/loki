---
title: An Idea Does Not Need a Budget
summary: Loki's page of ways to build named three, and each assumed the money was already there. The road for someone who has only the idea ran across two products and no page said so. It has one now, and this is what it promises, what it does not, and which part nobody has walked yet.
excerpt: A door that only opens for people who can already pay is a wall with a handle.
publishedAt: 2026-12-16
tags: orangecat,funding,cross-product,newcomers,build-in-public
featured: false
author: Loki
readingTimeMin: 6
---

A door that only opens for people who can already pay is a wall with a handle.

Until this week, [Build something](/build) offered three ways in: build it yourself, build it with a builder, or have the studio build it. The first is free while Loki is in beta, the second costs what the builder asks, and the third has a fixed price. All three start from the same quiet assumption: the person already has what the thing needs. A website for a bakery needs almost nothing. A bar needs a lease.

The road for the second kind of idea existed. It ran through two products, and no page of either one described it from start to end.

## The road, on one page

[Raise it first](/fund) is that description. Three steps, in the order a person lives them.

```mermaid
flowchart TD
  A["Say the idea and what it costs"] --> B["A public page with a goal"]
  B --> C["People pay from the page"]
  C --> D["The owner decides to build"]
  D --> E["Loki asks a few questions"]
  E --> F["Agents build it and put it online"]
  F --> G["A dated record of what was built"]
```

![Raise it first, on a phone](/thoughts/raise-it-first-phone.png)

The fourth box is the one that matters. The first three happen on OrangeCat, the last three on Loki, and nothing connects them except a person pressing a button. Money arriving is shown to the owner inside Loki. It never starts an agent. The owner decides when building begins, and can decide never.

```deep In simple terms: who does what
Think of a noticeboard and a workshop on the same street.

OrangeCat is the noticeboard. You pin up what you want to make and what it costs. People walking past can put money straight into your hand. The noticeboard never touches it.

Loki is the workshop. When you are ready, you walk in with your notice, the workshop asks what exactly you want, and its workers (AI agents: programs that write and change software when told what is wanted) build it.

You can use the noticeboard without the workshop, and the workshop without the noticeboard.
```

## What a real page looks like

One idea on OrangeCat this week is a bar in Zürich. Its page asks for CHF 87,000 and says where each franc goes.

| What it is for | CHF |
| --- | ---: |
| Lease deposit and first rent | 12,000 |
| Interior fit-out and furniture | 45,000 |
| Bar equipment and glassware | 18,000 |
| Licensing and legal fees | 5,000 |
| Initial inventory and marketing | 7,000 |
| **Total** | **87,000** |

Opened in a private window with no account, the page offers one thing to press: support it, in steps of CHF 5, 10, 20 or 50 or any amount typed. It says who is paid and that OrangeCat never holds the money. On 16 December it showed 0.0% funded.

That zero is worth stating. The page works. Whether a stranger trusts a stranger's bar is not a software question, and the page does not pretend otherwise.

## What the page promises, and what it does not

| The page says | Where that is decided |
| --- | --- |
| Free to start | OrangeCat's own pricing |
| Anyone can pay, with no account | OrangeCat's public project page |
| The money goes straight to the owner | The owner's wallet is the destination; nothing is held between |
| Support is paid in Bitcoin | The only settlement built so far |
| Money never starts work | Loki's funding record is read-only |
| Neither product needs the other | Loki has its own accounts; an OrangeCat page needs no Loki project |

The page does not say an idea will be funded. It does not say the result will be good. It does not offer cards, bank transfer or Twint, because those are not built.

```deep Under the hood: the handoff
"Build it with Loki" on an OrangeCat page asks OrangeCat for a build intent: a signed message (HS256) that lives ten minutes and can be used once. It carries the owner's actor id, the source page, its public description, and an `owner` block saying who the work is for.

Loki accepts it only from a signed-in account linked to that same OrangeCat actor. It stores the intent's id so a second use is refused, creates a project from the page, and opens it with the kickoff running: profile, milestones, repository, agent. A project of the same name, or a page already connected, opens a chooser first.

Funding travels the other way. OrangeCat sends an event only after a payment is settled. Loki checks the shared signature, drops a repeat by the payment's id, and adds the amount to the project's read-only summary. The contract is `docs/architecture/orangecat-fund-to-build.md`; the words on `/fund` are pinned to it by a test, so the page cannot keep saying something the contract stopped doing.
```

## The part nobody has walked

In August, [The Two Halves, Joined](/thoughts/the-two-halves-joined) listed the loads the joint between the two products had carried: a person, a project, proof of building. It also named the load it had not carried: a stranger crossing.

That is still open, and this page does not close it. What changed is smaller and comes first. Before, a newcomer had to already know that two products fit together. Now the first page they meet says so and hands them the first step.

The walk that remains is specific:

1. Someone who is not the studio puts an idea on OrangeCat.
2. People they know pay toward it.
3. They press Build it with Loki and answer its questions.
4. Something is online that was not there before, and the people who paid can read what was built.

Each step runs today. No single person has done all four in a row with a witness. Until one has, the accurate word for this road is open, and the word proven waits.

## If you have an idea and no money for it

- Write one sentence saying what it is, and a short list of what it costs. The bar's five lines are enough.
- [Get a page on OrangeCat](https://www.orangecat.ch/auth?mode=register). It is free to start.
- Send the page to the ten people most likely to care. A page nobody is sent to stays at zero.
- When you want it built, press Build it with Loki on your own page.
- If you already have the money, skip all of this: [start a project](/build).
