# R17.2 — The journey before and around sign-in

State: **partly**. Six of the nine things found live are handled in code, and
signing out ends on a page of its own.

## Built ("Found live", by its number)

- **2. `callbackUrl` is never an auth page**
  (`src/lib/auth/callback-url.ts`, used by the sign-in and sign-up forms):
  a place on this site only, never `/sign-in`, `/sign-up`, `/sign-out` or the
  password pages. Signing in after signing out lands on `/loki`, not back on
  the goodbye page.
- **3. Old addresses go to today's route**: `/chat` → `/loki`, `/login` and
  `/signin` → `/sign-in`, `/signup` and `/register` → `/sign-up`, `/welcome` →
  `/onboarding`, each in one hop, as an address (`src/config/redirects.ts`)
  and inside a `callbackUrl`. `/home` already went to `/inbox` in one hop.
- **4. One prompt when the session ended** (`SessionExpiredPrompt`, in the
  app's shell; `src/lib/session-expired.ts`). It watches every request the
  page makes. A 401 from Loki's own API makes it ask whether there is still
  a session, and only when there is none does it say "You were signed out".
  (A 401 from an endpoint behind a PIN while signed in is not expiry, and
  shows nothing.) "Sign in again" opens the sign-in page beside this one, so
  the screen and anything typed on it stay; coming back signed in closes the
  prompt and says so. Never "HTTP 401", never two prompts for two requests.
  Event streams that are not ordinary requests are not watched yet.
- **5. A sign-in that found no account** arrives on the waitlist page, which
  now says "That sign-in has no Loki account yet" and offers the waitlist.
- **6. While sign-ups are paused, the sign-in card's link for someone new
  says "Join the waitlist"** and goes there. It said "Create an account" and
  led to a page that sent them on to the waitlist. Both sign-in cards (the
  shared kit's and Loki's own) use the one link.

- **9. A welcome before onboarding's first form** (`OnboardingWelcome`,
  sheet `v5-onboarding-welcome-*`): "Welcome to Loki, Maria. Two quick
  things, then you can say what you want built." One button, no field. The
  first name is used when there is one; an email address is not a name.
  Someone sent back to onboarding with a reason (a taken handle) sees the
  form and the reason, not the greeting.

- **Signing out ends on "See you soon"** (`/signed-out`, `SignedOutCard`,
  sheets `v5-signed-out-v2-*`): "You're signed out of Loki on this device.",
  one filled **Sign in again**, and "Back to the home page". It used to end
  on the sign-in form. The page is reachable with no session; someone signed
  in who opens it goes to the app. It does not say that agents keep working
  (that line waits for a test that shows it, D50).

Also fixed, found on the way (its own commit, releasable by itself):
**confirming a waitlist entry failed for everyone**. See the main list.

Tests and pictures: `callback-url` (the landing rules, the old addresses, the
link while paused), `waitlist-card-browser` (the card for a newcomer and for
a refused sign-in at 360, 390 and 1280, dark and light: one filled button, in
the first view on a phone; `waitlist-*.png`), `onboarding-welcome-browser`
(`onboarding-welcome-*.png`, `signed-out-*.png`), `session-expired-browser`
(`session-expired-*.png`), `sql-dates-db` (the
confirmation link works, once, and keeps its first time).

## Not built

- **1. Invitations and the temporary Caddy rule**: a live configuration
  change that needs G's yes (D59). Nothing in the app changes it.
- **3, the last part**: an unknown path inside `callbackUrl` falling back to
  `/loki`. The form cannot know every route; a wrong guess would drop a real
  link, so an unknown path is still followed (it ends on the not-found page).
- **4, the last part**: event streams (the terminal's live stream) are not
  ordinary requests; an ended session there still shows as a stopped stream.
- **5, the last part**: the email prefilled from the provider. The refusal
  comes back with a code only, not the address.
- **6, the suggestion**: "Explore the demo" moving to the landing (D58).
- **7.** Google through the shared sign-in. **8.** The live counters strip.
- The rest of the onboarding sheets: a suggested handle accepted in one
  tap, one question at step 2, the language link.
- One pinned `@bitbaum/accountkit` version with the three kit fixes.
- The walks (a) to (h): they need the running app.
