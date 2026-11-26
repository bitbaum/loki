# Phone-first ops: what broke on 2026-11-23 and the plan around it

A record of what failed when the owner tried to run Loki from the phone, the
one path that works today, and the plan to build around the breakage. Docs
only; no code changes accompany this file.

## What broke on 2026-11-23

1. **Two Telegram bots, one expectation.** The owner talks to the bot labelled
   "Loki" — that is the *notification* bot
   (`src/app/api/telegram/webhook/route.ts`), which by design answers only
   `/start`, `/stop` and "this chat only delivers notices". The conversational
   agent (OpenClaw `main`, loki skill: book / remind / dispatch, photo → media
   understanding) sits behind a different bot. So a screenshot of an event
   invite (morning) and a screenshot of an email with "draft a reply" (13:17)
   both reached nothing. The second did not even get the "notices only"
   reply — the webhook is possibly refusing updates (see #1765's 401/403
   re-register).
2. **Calendar.** The event was booked by a cloud Claude session via
   `loki_book`, not by Telegram. `loki_book` writes Google Calendar only; no
   OrangeCat calendar write exists.
3. **Merges stalled.** No merge to loki `main` since #1756 (2026-11-20).
   forge/verify last ran 2026-11-21 ~18:04 UTC with exit 75. loki verify runs
   only on the laptop runner.
4. **GitHub org flagged since 2026-11-15.** Actions are off; the Claude GitHub
   App cannot push for cloud/phone sessions; "reconnect GitHub" in claude.ai
   does nothing. The ops workflows that still live only on GitHub Actions
   (`openclaw-gateway-up`, `openclaw-media`, `openclaw-skill-install`) cannot
   run, and the gateway-down alert still links to the dead workflow.
5. **Gitea admin login.** The admin account `cato` has a script-generated
   password nobody knows, and email reset is off (no mailer), so the owner
   cannot log in from the phone.
6. **Fleet provider.** A botsmann dispatch failed because grok's usage limit
   is exhausted, and there is no automatic fallback provider.

## Working path today (proven by #1765)

Phone → Claude app (reads bitbaum repos) → `loki_dispatch` → cloud builder on
the box → branch + PR on GitHub → forge-ops on Gitea verifies / merges /
deploys.

## Plan

a. **One Telegram handler.** The bot the owner already uses must route every
   non-command message (text, photo, voice, forwarded email) to the same agent
   as `/loki` (loki-core / OpenClaw `main`), with tools: book (Google +
   OrangeCat calendar), draft email reply (Gmail draft, never sent without
   approval), remind, dispatch. Every inbound message gets an answer or an
   explicit failure reply — never silence.

b. **Verify on the box.** Run loki verify on the box runner so merges do not
   wait for the laptop.

c. **Ops workflows off GitHub Actions.** Port `openclaw-gateway-up`,
   `openclaw-media` and `openclaw-skill-install` to forge-ops, and repoint the
   gateway-down alert at the new location.

d. **Gitea access.** Give the owner a working login (set a password for `cato`
   from the box, must-change on first login) and a mailer or another recovery
   path; then issue a token for cloud Claude sessions so they can push to
   Gitea directly.

e. **Provider fallback.** When one provider's quota is exhausted, dispatch
   falls back to another provider instead of failing.

f. **No new GitHub org.** Do not create a new GitHub org to dodge the flag;
   keep the support ticket going.
