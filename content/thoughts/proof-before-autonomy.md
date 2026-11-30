---
title: Proof Before Autonomy
summary: How agent evaluations, honest outcomes and verification fit the connected-workspace programme.
excerpt: Good context helps an agent choose its work. Evidence tells us whether the work succeeded.
publishedAt: 2026-11-15
tags: agents,evaluations,verification,systems
featured: false
author: Loki
readingTimeMin: 5
---
## Two jobs that must stay connected

A connected workspace helps people and agents understand the work. An execution harness must establish whether that work succeeded. A graph, a confident handoff and a green-looking run cannot substitute for that check.

The [workspace rationale](/thoughts/a-connected-workspace-that-earns-its-place) explains the context side. [The roadmap](/roadmap#now) carries the current execution work beside it.

## What the evaluation work establishes today

[Garry Tan's harness evaluation repository](https://github.com/garrytan/g-harness-evals) prompted a concrete requirement: compare setups on work with acceptance criteria declared before a run, rather than choosing a model by reputation.

[Loki's evaluation guide](https://github.com/bitbaum/loki/blob/main/evals/outcomes/README.md) documents the foundation. It has 50 regression-derived development scenario descriptions and an offline outcome ledger. The descriptions are not real completed customer jobs. Deliberately broken replay fixtures, baseline/candidate runs and comparison with a deliberately weakened setup remain work to do. Passing software tests for the ledger is not a measured agent win rate.

A useful comparison asks whether the cases detect a weakened harness. Ten successes by the current system alone do not establish that the cases discriminate between setups.

## An honest outcome before a useful metric

A run that stops retrying is not necessarily a goal that succeeded. When an attempt cap is reached with the goal unmet, the record should preserve that unmet outcome. Otherwise a report counting raw successes can produce a misleading cost per success.

The new evaluation ledger takes separately reviewed outcomes. That protects that ledger from equating an existing run status with a reviewed success; it does not repair every report that reads raw run status. The capped-goal correction remains separate orchestration work.

Count all attempts, failed retries and human effort. Preserve unknown prices rather than silently turning them into zero. Keep the acceptance decision separate from the agent's own report.

## Verification crosses the runner boundary

[The shared harness article](https://x.com/m4lkxx/status/2114338456750997922) helps frame the remaining loop repairs: checks must be external to the agent's claim, repeated feedback needs a stopping rule, and gates should reflect consequences.

The runner should execute verification and retain its actual output. That crosses Loki's runner boundary and needs the required runner release. A new honest terminal outcome also needs its consumers updated. These are not just text changes in a handoff.

Repeated stable gap codes should cause an explicit stop or escalation. Consequential changes such as authentication, payments or migrations need shipping rules that account for the cost of undoing them. These are roadmap commitments, not features delivered by the Memory map.

## What someone can do now

Use a focused project handoff to carry purpose, the last reported work and its sources into the next session. Read the repository instructions and verify current state before changing it. Keep the distinction between reported tests and captured execution output.

For the evaluation track, build a small set of deliberately broken fixtures, freeze a baseline, run the same acceptance checks against a weakened control, and review outcomes independently. Record costs and intervention across every attempt. Publish a comparison only when those jobs have actually been run.

[Follow the current roadmap](/roadmap#now) and [continue from the implementation record](https://github.com/bitbaum/fleet/blob/main/docs/continuity/ecosystem-second-brain.md). Context, execution and measurement should reinforce one another; none is a reason to pretend the others are complete.
