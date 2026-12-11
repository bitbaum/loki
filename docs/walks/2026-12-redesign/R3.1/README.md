# R3.1 — Languages prepared

State: **started**. What needs no translation is built: Loki answers in the
language the person writes in; the page says its language and the way its
text runs from one rule; other scripts have fonts to fall back to; and
left/right layout can no longer grow. **The message catalogue exists and the
shell's navigation reads from it** (11 Dec): 175 keys. The large part is
still ahead: 5,165 visible strings in 544 component files are written in the
components.

## Built

- **Loki answers in the language the person writes in**
  (`src/lib/loki/answer-language.ts`): one sentence, in every set of
  instructions Loki is given (the agent loop, the one-piece fallback, the
  retry for a general question). Names, code, commands and the fixed
  sentences that code matches on stay as they are. The widget's two
  assistants already said this to visitors. Test: `answer-language`.
- **The interface language is chosen by one rule**
  (`src/lib/i18n/language.ts`, `pickLanguage`): the account's choice, then
  this browser's cookie, then the browser's own list, then English.
  "Follow browser" undoes a choice. Only a language that has a catalogue is
  ever returned, so nobody lands on a page of keys: today that is English
  for everyone. The eleven languages of the PRD's order are listed, each in
  its own name (Deutsch, 日本語, العربية), all but English marked as not
  available. Test: `language-choice`.
- **`lang` and `dir` on the page** come from that rule (the root layout),
  not from a fixed "en".
- **A mirrored test language for the walk** (`en-XB`: English text on a
  right-to-left page), accepted from the cookie outside production only. It
  is how R18 can find what does not mirror before any Arabic exists.
- **Fonts for other scripts**: after Geist, which does not carry them, the
  system's own fonts for Chinese, Japanese, Korean, Arabic, Hindi and Thai.
- **Left/right layout cannot grow** (`logical-css-ratchet`): 441 classes and
  CSS lines under `src/` name a side by "left" or "right" and so will not
  mirror. The test fails when that number rises and says the start/end form
  to use. It is a count, not a ban: a terminal, code and a chart stay
  left-to-right on purpose.

- **The message catalogue** (11 Dec; `src/messages/en.json`), in the format
  `next-intl` reads: nested groups and ICU messages (placeholders, plurals,
  select).
  - *Where it is*: under `src/`, not at the top of the repository as the PRD
    writes it. The server's runner reads the navigation config and is
    shipped a named list of folders; a guard (`runner-ships-imports`)
    failed on a top-level `messages/`. Everything under `src/` ships
    everywhere already, so no deploy script had to change.
  - *The reader* (`src/lib/i18n/messages.ts`, `src/components/i18n/
    Messages.tsx`): `const t = useT(); t("shell.search")`. A key is typed
    from the English file, so a key English lacks does not compile. Plural
    forms and digits follow the language (`Intl.PluralRules`,
    `Intl.NumberFormat`). A key another language lacks reads as English,
    never as a blank or the key. The root layout gives the page's language
    to everything under it. A page drawn on the server asks
    `const t = await getT()` (`src/lib/i18n/server.ts`), which reads the
    request's language once, the same read the layout uses for `lang` and
    `dir`.
  - *One source*: `src/config/navigation.ts` now reads every label,
    description, section name and menu row from the catalogue; no English
    is written twice.
  - *Moved so far*: the sidebar (entries, sections, the lock), the phone's
    bottom bar, the phone's More sheet, the top bar's search, and the
    public header's links, phone menu and footer, its header actions and closing block, the Help panel and the bell's panel. Eleven files hold no
    visible text of their own, and a test keeps them so.
  - *The long-text test language* (`en-XA`): English with accents and about
    40% longer, derived from the catalogue with every placeholder and plural
    left as it was. Like the mirrored one (`en-XB`), accepted from the
    cookie outside production only and never offered.
  - *What the two test languages found at once*, both repaired:
    1. "Help and report a problem" was cut off with "…" in the More sheet
       once longer. Menu rows now wrap; the row grows.
    2. On a mirrored page the menu's names stayed at the left edge, away
       from their icons at the right (`text-left`). Now `text-start`; the
       left/right count is 440.
    Pictures: `bar-*.png`, `more-*.png`.
  - Tests: `message-catalogue` (the reader, one source, the long-text
    language, converted files hold no text, every key asked for exists),
    `languages-shell-browser` (the bottom bar and More sheet at 360 and 390
    in both test languages: nothing cut, nothing off the side, no tabs
    overlapping, names beside their icons when mirrored).

## Not built

- **`next-intl` is not installed**, so the reader is this build's own
  (about 150 lines, the part of ICU the catalogue uses). The PRD names
  `next-intl`. This app's `node_modules` on the laptop is the owner's
  checkout, which a build session does not install into. The catalogue is
  in `next-intl`'s format and a caller gives a key and values either way, so
  the change is the reader and the provider, and no caller. **Provisional,
  owner to confirm**: keep the small reader, or install `next-intl`.
- **Moving the rest**: 5,165 strings in 544 files under `src/components`
  and `src/app` (counted 11 Dec by `scripts/test/lib/visible-text.ts`, which
  reads the syntax tree: JSX text and `aria-label`, `title`, `placeholder`,
  `alt`, `label`). The test covers the files moved so far, not the tree: a
  tree-wide rule today would fail every other lane's next screen. A file
  joins the list when its last string has moved. Also not moved: words
  built in `src/config/*-copy.ts` and `src/lib` (sentences made by code),
  emails, notifications, and most server-rendered pages (their reader
  exists now; two components use it).
- **The chooser** in Settings, the public footer and the phone menu. With
  one language there is nothing to choose; it comes with the second
  catalogue. The account has no field for the choice yet (a migration).
- **Converting the 441** left/right uses, and mirroring the directional
  icons.
- Dates, numbers and currency by the person's region (today one locale for
  everyone, `src/lib/constants/locale.ts`).
- The fixed sentences Loki must say exactly (the "no basis" sentence, the
  bold line that starts a build) stay English inside an answer in another
  language, because code matches on them. They move to the catalogue.
- The shared packages' strings (`@bitbaum/chatkit`, `@bitbaum/accountkit`)
  are those packages' own work.
