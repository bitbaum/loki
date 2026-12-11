# R3.1 — Languages prepared

State: **started**. What needs no translation is built: Loki answers in the
language the person writes in; the page says its language and the way its
text runs from one rule; other scripts have fonts to fall back to; and
left/right layout can no longer grow. The large part is **not built**: the
message catalogue. Every visible string is still written in the components.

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

## Not built

- **The message catalogue** (`messages/en.json`) and the library that reads
  it (`next-intl`, which is not installed in this app; adding it is a
  dependency change and was not made on a laptop with under 10 GB of disk
  free).
  Until it exists there is no test that fails on a hard-coded string, and no
  long-text test language.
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
