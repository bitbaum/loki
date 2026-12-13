# R6 — home-screen web app, push tokens, deep links

## Built

- The installed app opens on `/loki` (`public/manifest.json` `start_url`).
  Its `id` stays `/control`: that is the install's identity, and changing it
  would make every phone that already installed Loki hold a second app.
- The service worker is registered when the app loads
  (`RegisterServiceWorker` in the root layout, production only), not only when
  someone turns notifications on.
- A page load with no network gets a page that says "You are offline", with
  one button, in dark or light by the device's setting. It is built inside the
  worker; **nothing is cached**, so no private page and no API answer is kept
  on the device.
- Every address a notification, an email or a phone app may open is listed in
  `src/config/deep-links.ts`. `scripts/test/deep-links.ts` (passing) checks
  each has a page.

## Not built, and why

- **Install walk on iPhone and Android.** No phone and no running app here.
  Nothing in this folder claims the install was tried.
- **Install help.** Not written.
- **Push subscriptions with a `platform` field.** It needs a column on the
  subscriptions table. The migration is additive, so the one yes covers it,
  but this lane has no database to generate or try a migration against, and a
  migration that was never run is not something to hand over as done.
- The worker's default notification address is still `/control`; it redirects
  to `/inbox`.
