# How Loki's pages look

The bar every page is held to. Started as the design reset of October 2026;
rewritten in December 2026 for the look the app has now: a native app on a
phone, a carefully made desktop app on a wide screen, light and dark.

Values live in `src/app/globals.css` and nowhere else. This file says what to
build with them. `CLAUDE.md` and `AGENTS.md` have the layering (tokens, theme,
`ui-*` classes, JSX).

## The ground

- **Tone separates, not lines.** The page is the darkest (or greyest) tone;
  what lies on it is a step lighter: `--surface-group` for lists and grouped
  settings, `raised` for a control, `overlay` for what sits on that, `modal`
  and `drawer` for sheets. A border is the last resort.
- **A list is rows on one rounded ground** (`List`), hairlines inset to the
  text. Never a card per row, never a card in a card.
- **Colour means state.** Red: broken, needs you now. Amber: needs you soon.
  Green: working. Everything else is grey text.

## The rules

1. **One title per page.** A page passes `title` to `PageLayout`; on a tab of a
   place (Inbox, Compute, Activity) the place's name is drawn. On a phone it is
   the large title that settles into the bar. Exactly one `<h1>`.
2. **No explanation under a title.** A subtitle is a fact about this thing (a
   machine's size, an idea's date), never what the page is for. The empty
   state explains, once.
3. **One job per screen.** The first view answers the page's question. Detail
   is folded (`Fold`), in a sheet (`DetailSheet`) or a tap away.
4. **Rows say one thing.** Title, one secondary line, one trailing fact. Lines
   that repeat are one line with a count.
5. **One primary action**, in the page's action slot. The rest is in a row's
   menu.
6. **Only the bars and a composer stick.** Filters scroll away.
7. **Choices fit or are a menu**: `Segmented`, else `ChoiceMenu`. Figures are a
   sentence or a meter, not a row of tiles.
8. **Words a person would say.** No internal names, ids, paths, raw errors or
   UTC times. A failure says what happened and what to do next. Two sentences,
   a colon or a comma; never a long dash.
9. **Empty is quiet**: an icon, one line, one button.
10. **Old is gone.** Counts count what still needs the person.
11. **A wide screen is used**: two or three columns (`ui-pcols`, `ui-two-up`,
    `ListDetail`), never one phone column with empty sides. No page sets its
    own width.
12. **44 px** for everything a finger presses.

## Type

| Token | Size | For |
|---|---|---|
| `--text-app-title`, `--text-page-title` | 28 px bold | a screen's name |
| `--text-section` | 20 px | a section's name (`SectionHeading`) |
| `--text-headline`, `--text-bar-title` | 17 px | a card's or a sheet's name; the settled title |
| `--text-meta` | 13 px | a row's trailing fact, a field's label |
| `--text-micro` | 12 px | a tag; nothing is smaller |

## Parts

One of each, in `src/components/ui/`. `scripts/test/shared-parts-ratchet.ts`
fails when a page draws its own again, or writes a long dash.

| Part | For |
|---|---|
| `PageLayout` | every signed-in page |
| `Section`, `SectionHeading` | a titled part of a page |
| `List`, `ListRow`, `ListSearch` | every collection |
| `SettingRows`, `SettingRow` | settings and facts with a control |
| `ProgressBar` | every meter; give it a `label` where it is a reading |
| `Fold` | what most people do not need at once |
| `DetailSheet`, `Modal`, `ModalForm` | one thing opened; a form |
| `Segmented`, `ChoiceMenu` | choices |
| `EmptyState` | nothing here yet |
| `ListDetail` | a list with the open item beside it |

Public pages use `PublicPage`; sign-in and link pages use `AuthShell`.

## How a page is checked

At 390, 768, 1024, 1440 and 1920 px, light and dark: no sideways scroll, no
word cut at an edge, one `<h1>`, at most one filled button on the first
screen, nothing over the content, and every word passes rule 8.
