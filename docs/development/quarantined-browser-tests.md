# Quarantined browser tests

Twelve `scripts/test/*-browser.ts` files cannot run in an agent sandbox,
because Chromium cannot launch there. They are listed by name in
`scripts/test/quarantine-browser.json`; `pnpm run test:unit` skips exactly
those off CI and prints `QUARANTINED (no Chromium in sandbox)` for each. CI
(`CI=true`) runs all of them, so the merge gate is unchanged.

TODO: the upcoming redesign lane makes headless Chromium work in lanes. When it
lands, delete the list and the block in `scripts/test-unit.ts` that reads it.
Never add a file to the list without an owner decision.
