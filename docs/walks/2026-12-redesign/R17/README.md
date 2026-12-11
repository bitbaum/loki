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

- **The landing's first screen while sign-ups are paused** (11 Dec; sheets
  `v5-landing-paused-*`). One function decides it (`landingHero`): a visitor
  while sign-ups are paused gets an email field and **Join the waitlist**
  where the composer is otherwise; someone with an account, and everyone
  while sign-ups are open, gets the composer as before. Before this the
  paused page took a sentence in the composer and then sent the person to
  a page that said sign-up is paused.
  - It posts to the same route as the waitlist page and says the same words
    after ("Check your inbox"). Only the email is sent.
  - Under it: "Sign-up is paused for now…", then, quietly, "Already have an
    account? Sign in" and "Change a website you have".
  - **Provisional, owner to confirm** (both are suggestions in the PRD):
    "Explore the demo" beside the sign-in link (D58), shown only where the
    demo is switched on and leading to the sign-in page, where the demo's
    button and its note are; and **no counters strip** on the paused first
    screen (D52). The strip still shows when sign-ups are open or the
    person is signed in.
  - Different from the sheet: the waitlist's privacy line is under the
    field. The sheet does not draw it; an email is collected here, and the
    line is the launch text that goes under every such form.
  - **The block that ends each public page** holds the same email field
    while paused (sheet `v5-public-footer-desktop`): the field, the button
    and the privacy line, under the block's own "Sign-up is paused for
    now…". It was a button to the waitlist page.
  - Pictures: `landing-paused-*.png`. Tests: `landing-paused-browser`,
    `public-story`.

- **The header, the footer and the phone menu from one list** (11 Dec; PRD
  4.1, 4.3 points 5 and 8; sheets `v5-public-footer-desktop`,
  `v5-public-menu-v2-phone`). Each kept a list of its own and they had
  drifted: the phone menu left out No screen, Whitepaper, Releases, License
  and Terms. Now `src/config/public-chrome.ts` is the one list:
  - *Header* on a computer: Why Loki, Pricing, Thoughts, Docs, Download as
    plain links. The "Product" drop-down is gone.
  - *Footer*: the mark and the mission, then **Product, Start, Company**;
    "Report a problem" in Company beside Support. The header's five places
    are not repeated.
  - *Phone menu*: the five places large, then the one action and Sign in,
    then the footer's three groups two to a row, then the sibling sites.
    A browser test compares the two: the phone menu reaches every place a
    computer does.
  - Their words are in the message catalogue (R3.1); in the long-text test
    language nothing in the menu is cut.
  - The sitemap reads the same list.
  - Different from the sheet, on purpose: the footer's bottom line stays
    "© 2026 Loki, run by Cato" (the sheet adds "Open source under the MIT
    licence", which is G's call, and "Zurich", which no page states); the
    language chooser is not drawn (one language); the folded list of the
    studio's sites stays (it is why those sites have a link from anywhere);
    the phone menu keeps Appearance (a signed-out person's only way to
    change the theme on a phone) and lists the sibling sites, which the
    sheet leaves out, so that it reaches everything the footer does.
  - Gone from the footer: "Loki on OrangeCat" (the Support page links
    it) and "Sign in" (the header's). `src/lib/visitor-link.ts` served only
    the old footer and is removed with its test.
  - Pictures: `footer-*.png`, `menu-*.png`. Tests: `public-chrome`,
    `public-chrome-browser`.

Test: `public-story` (the action open and paused; a link signed in, signed
out and paused; the closing block's words while paused contain none of the
words the PRD rules out; the five components ask the one function and none
writes the label itself), `build-paths`.

## Not built

- **Pricing** while closed: the 8.1 heading, "Planned price · not on sale
  yet", no buy button. The pricing page still says "Start free" and offers
  to reserve. These are public statements about money; they are the PRD's
  words (D51) and are left for a change G sees by itself.
- "Free while Loki is in beta" inside longer texts (the whitepaper, Support,
  the docs' quickstart, the social picture): the content pass (R17.1).
- The sign-in card to `v5-signin-card-*`, the invitation pages.
- The language chooser in the footer and the phone menu (comes with the
  second language); the floor band behind the footer.
- Pictures: the public pages are drawn on the server with the session and
  the database; this build has not run the app.
