---
created_date: 2026-12-08
last_modified_date: 2026-12-08
last_modified_summary: First version — two browsers, what each is for, and the steps to Loki acting in yours.
---

# Two browsers: yours and Loki's

**Status:** asked for by G on 8 Dec 2026 ("don't Grok, Claude, Codex, Gemini
freely use their browsers? Shouldn't we do the same for Catbot and Loki?").
Step 1 is built; steps 2–3 are decided here and not built.

## The two

| | Loki's browser | Your browser |
|---|---|---|
| What | Headless Chromium on Loki Cloud (`lib/bot-browser*`), shown as a picture in the Terminal's browser panel | Your own Chrome, Brave or Firefox, with the Loki extension (`extension/`) |
| Signed in as | nobody — a fresh profile per session | you |
| For | agents working unattended: Cat Bot, Loki's sessions | anything that needs you: Google, banks, your accounts |
| Google sign-in | refused by Google, by design — the panel says so | just works |

The labs that do this well run the agent in the person's own browser (an
extension, or a browser they install). Loki does the same, through the
extension it already has, rather than trying to make an automated browser
pass for a person.

## Step 1 — Send this page (built, 8 Dec)

The extension's toolbar button sends the tab in front (address, title, a
picture) to your Loki: one page per press, `activeTab` only. The Terminal's
browser panel shows it as "Your browser", with "Fix this" under it.

Why a key and not your session: a browser does not send Loki's SameSite=Lax
session cookie with an extension's request (measured). The extension's script
on Loki's own pages fetches a signed "send pages" key there
(`/api/browser/own-page/key`), which can do only that one thing.

## Step 2 — Loki watches a tab you choose (next)

You press "Let Loki watch this tab". Until you stop it, the extension sends
that tab's page after each load, so "Fix this" always has the current page,
and the panel shows a live picture. Stops on the button, on closing the tab,
and after an hour. Same key, same endpoint, a stream instead of one page.

## Step 3 — Loki acts in a tab you hand over (later, with care)

Clicking and typing in your own browser uses `chrome.debugger` (Chromium) — a
permission the browser warns about, rightly: it can do anything in that tab.
So:

- only in a tab you hand over, with a banner the browser itself shows;
- every step shown in the panel as it happens, and "Take back" always one tap;
- never on a page with a password field or a payment form without asking you
  in the panel first, and never typing a password, card or bank number;
- Firefox has no `chrome.debugger`: there it stays steps 1–2.

Not before steps 1–2 are in daily use, and not unattended.
