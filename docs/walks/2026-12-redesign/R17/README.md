# R17 — Public and account pages

State: **started**: the "one story while sign-ups are closed" is in the
header, the phone menu, the landing and the blocks that end each page. The
page-by-page redraw to the `v5-*` sheets and the pricing words are not done.

## Built

- **One function decides the action for someone new**
  (`src/lib/public-story.ts`): "Start a project" (to sign-up) while sign-ups
  are open, **"Join the waitlist"** (to the waitlist) while they are paused.
  A server component reads `signupsOpen()` once and passes the answer in.
- It is used by
  - the public header's one filled button,
  - the phone menu's first action,
  - the block that ends the landing, Why, How it works, Compare, No screen,
    Roadmap, Thoughts and Fleet ("Join the waitlist. Sign-up is paused for
    now. Leave your email, and we'll invite you when it reopens."),
  - the rows of "What it solves" and the three ways to build, where a row
    led to sign-up.
  - the block that ends the whitepaper (its own words while open, the
    waitlist while paused).
- The small line above the landing's headline no longer says "Free" while
  nothing can be started ("Open source").
- **"Report a problem" in the public footer and in the phone menu**, on
  every signed-out page: it
  opens the report sheet where the page has it, and is a plain link to "Get
  help" where it does not. Before this a signed-out person on a computer had
  no way to report a problem (test in `waitlist-card-browser`).
- **An error page for the public pages** (`src/app/error.tsx`, sheets
  `v5-error-*`): "Something went wrong on our side.", **Try again**, and
  "Still broken? Tell us" (the report sheet, or Get help where the sheet is
  not there). Without it a failure outside the signed-in shell showed the
  framework's bare page. The signed-in error page has the same "Tell us"
  link now.
- Someone signed in still sees "Open Loki" in all of these, paused or not.
  "Sign in" stays "Sign in".

Test: `public-story` (the action open and paused; a link signed in, signed
out and paused; the closing block's words while paused contain none of the
words the PRD rules out; the five components ask the one function and none
writes the label itself), `build-paths`.

## Not built

- **Pricing** while closed: the 8.1 heading, "Planned price · not on sale
  yet", no buy button. The pricing page still says "Start free" and offers
  to reserve. These are public statements about money; they are the PRD's
  words (D51) and are left for a change G sees by itself.
- The landing's paused first screen to its sheet (an email field in the
  hero, "Already have an account? Sign in", the counters strip removed, D52).
- "Free while Loki is in beta" inside longer texts (the whitepaper, Support,
  the docs' quickstart, the social picture): the content pass (R17.1).
- The sign-in card to `v5-signin-card-*`, the invitation pages; the footer's "Company" column (the footer has three columns today,
  and "Report a problem" sits under "Help and legal").
- Pictures: the public pages are drawn on the server with the session and
  the database; this build has not run the app.
