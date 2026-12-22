# R87 — a session never vanishes silently

created_date: 2026-12-22
last_modified_date: 2026-12-22
last_modified_summary: Ended sessions stay under Earlier with the reason and Resume; screenshots at 390 and 1920.

On 21 Dec 2026 a working Codex session was stopped at 14:35 by the memory
watchdog. By 14:52 the terminal showed "Nothing open", the ended session was
not listed, and no alert was raised.

## What the pictures show

The terminal sidebar with no live session. Open says the last session ended.
Earlier lists the session with the reason — "Stopped by Loki at 14:35: the
session used 10.8 GB, more than the 7.0 GB one session may have" — and Resume.

- `terminal-ended-390.png` — phone width
- `terminal-ended-1920.png` — desktop width

## How it was checked

`npx tsx scripts/test/session-end.ts` and
`npx tsx scripts/test/session-never-vanishes-browser.ts`.
