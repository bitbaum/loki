# DLE-13: Loki visual redesign

Owner, 6 Dec 2026, on a phone in a session: "have we not finished redesigning
Loki? What the hell?" The 390px capture showed a five-row provider card with
five Sign in buttons stacked above the session header, and a "Paused" edge tab
over the transcript. This pass removes stacked chrome; it adds no feature.

## Rules (every screen)

- One header line, one primary button, nothing above the header but the app bar.
- Nothing overlaps the transcript or the composer at 390, 768 or 1440.
- Status is a chip (dot + one word), detail is one tap behind it in a sheet.
- Type scale: page title `text-bar-title`; row title `text-base`/`sm` medium;
  meta `text-micro` secondary. One accent (`accent-*`), used for the active
  segment and the primary button only.

## Session page (`/terminal`), phone first

Regions, top to bottom:

1. **Header** (one row): back · project (button: session list) with one
   sub-line "task · state · model" · provider chip · feedback icon · ⋮.
2. **View toggle**: Chat | Terminal (| Browser, only when a browser is open),
   a compact 32px segmented pill under the header row.
3. **Action banner** (only when needed): one slim line, one button, shown only
   when the provider the current session runs on is signed out or about to
   expire. Otherwise absent.
4. **Session**: full remaining height (chat transcript, or the real terminal).
5. **Composer**: the one SessionComposer.

States of the provider chip: `Ready` (green dot), `Sign in` (amber: a provider
used for development needs a sign-in), `Expiring` (amber). Its sheet lists
only Claude, Codex and Gemini; Grok and Cursor are not development agents and
are not listed; no "needs approval" wording.

Feedback: the widget's edge tab is replaced by a 32px spiral icon in the
header (`data-fc-place="host"`), so nothing floats over the transcript.

Chat: a tool step reads as one human line ("Ran tests", "Edited Header.tsx",
"Checked git"); the raw command is in the expanded detail. Copy / Listen /
Share under an answer show on hover, on focus, or after a long press.

## Home and other pages

Home: Needs you → Being built (human step) → Done; one primary button per
card; start failures never under Done; no raw shell lines. Chat, Projects,
Approvals, Feedback, Today: same shell, one header line, same card style, one
primary button each. See "As built" for what this pass reached.

## Touched files (DLE-12 overlap rule)

Layout, header, chip and CSS only. No terminal attach, PTY, socket, PIN or
auth file is edited. New: `terminal/ProviderStatus.tsx`,
`lib/agents/provider-chip.ts`, `lib/tool-line.ts`, `hooks/use-long-press-reveal.ts`.
Edited: `TerminalMobileHeader.tsx`, `TerminalPageClient.tsx`,
`TerminalSurface.tsx` (header props only), `ClaudeChatView.tsx` (tool line,
actions), `globals.css`. Removed: `ProviderSignInPanel.tsx`.

## As built

(Filled in at the end of the pass.)
