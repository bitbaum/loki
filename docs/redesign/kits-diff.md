# Kits diff for the DLE-13 visual redesign

Question (DLE-13 brief): Loki bundles `@bitbaum/accountkit` 0.32.1 and
`@bitbaum/ai-kit` 1.31.0, while `bitbaum/kits` has accountkit 0.35.0 and
ai-kit 1.35.0. Do the newer versions change anything visual (the provider
sign-in panel, chat components, tokens, CSS)? Is the provider-panel mess the
kit's or Loki's, and is a bump part of the fix?

Read on 6 Dec 2026 from the `bitbaum/kits` commit history (`packages/accountkit`,
`packages/ai-kit`) and from the versions installed in this checkout
(`node_modules/@bitbaum/*/package.json`).

## accountkit 0.32.1 → 0.35.0

| Commit | Version | What changed | Visual? |
| --- | --- | --- | --- |
| a498d6c0, a0197d19 | — | one pnpm workspace; release through GitLab | No |
| 7f049c29 | 0.34.0 | `auth/managers` (who may manage a product), roles, schema | No: server code and schema, no CSS, no component |
| edb0cda9 | 0.35.0 | `AccountPanel` takes a page to go to after an account is deleted | No: a new prop, same markup |

No CSS, token or component layout change in this range.

## ai-kit 1.31.0 → 1.35.0

| Commit | Version | What changed | Visual? |
| --- | --- | --- | --- |
| a7acf30f | 1.33.0 | `choice.ts`: own key, free models or a paid plan as one choice | ai-kit: no. The same commit ships **chatkit 0.48.0** with a new `ModelSheet`, `use-model-options` and +54 lines each in `styles.css` and `styles/voice.css` |
| f0fb7553 | 1.34.0 | per-link output cap (`chain`, `complete`, `stream`) | No |
| 20b0d655 | 1.35.0 | Brave web search key name; `webSearchConfigured` | No |

ai-kit has no UI. The only visual change in this window is chatkit's model
sheet (chatkit 0.48.0; Loki has chatkit 0.45.0).

## Conclusions

- **The provider-panel mess was Loki's, not a kit's.** The five-row card with
  a Sign in button per provider was `src/components/terminal/ProviderSignInPanel.tsx`
  (removed on 8 December 2026, #1791) over `src/lib/agents/provider-auth.ts`.
  Neither kit has a provider sign-in panel. DLE-13 replaces it with one chip
  and a banner shown only when needed
  (`ProviderStatus.tsx`, `lib/agents/provider-chip.ts`).
- **A bump is not part of this fix.** accountkit 0.35.0 and ai-kit 1.35.0
  change no pixels Loki draws. Not bumped in this branch.
- **Recommended separately:** bump both kits in a dependency-only PR (no
  visual risk, keeps Loki on the published line). Look at chatkit 0.45 → 0.48
  on its own: its new `ModelSheet` and CSS could change the composer's model
  chip, so it needs screenshots of the session box at 390px and 1280px.
