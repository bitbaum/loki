# R17.1 — Content list

State: **started**. This is the list the PRD asks for, begun from a search of
everything a signed-out person reads for the claims the PRD rules out (6.1.1,
"One story", and 2.2). It is **not yet a page-by-page read**: a row marked
"searched" was checked for those claims only. No screenshots yet (the public
pages are drawn on the server; this build has not run the app).

What was searched for: "Start a project", "Start free", "Create an account",
"Free while in beta", "Buy", trial wording, "unlimited", build and answer
counts, "engine" and "provider" for an AI tool, "Your computer" as a machine's
name, and where "open source" or "MIT" is said.

| Page | File | Found | Changed | Left |
|---|---|---|---|---|
| Landing | `src/app/page.tsx`, `src/config/brand.ts`, `src/config/marketing-content.ts` | The line above the headline said "Free while in beta" with sign-ups paused; the closing block and two rows said "Start a project" | With sign-ups paused: "Open source" only; the closing block and the rows offer the waitlist (`lib/public-story`) | The paused first screen to its sheet (an email field in the hero; the counters strip removed, D52). "Explore the demo" as a quiet link (D58) |
| Public header and phone menu | `src/components/public/PublicHeaderActions.tsx`, `PublicNav.tsx` | "Start a project" with sign-ups paused | "Join the waitlist" with sign-ups paused, from the one function; "Report a problem" is in the footer and the phone menu | — |
| Why, How it works, Compare, No screen, Roadmap, Thoughts, Fleet | their pages, through `FinalCta` | The closing block said "Start a project. Free while Loki is in beta." with sign-ups paused | The waitlist's words with sign-ups paused | Read each page; "open source" and "MIT" wait for the licence decision (not switched yet) |
| Whitepaper | `src/app/whitepaper/page.tsx`, `content/whitepaper.md` | The closing block said "Create an account … Get started" with sign-ups paused | The waitlist with sign-ups paused; its own words unchanged with them open | Read the paper itself against what the redesign builds |
| Pricing | `src/app/pricing/page.tsx`, `src/app/pricing/[plan]/page.tsx`, `src/config/plans.ts` | "Start free", "Create an account to reserve", "About N Sonnet-class answers a month" (D18 rules the count out), "Loki is free while prices are not announced" | Nothing: these are public statements about money | G's yes on the PRD's words for a closed pricing page (the 8.1 heading, "Planned price · not on sale yet", no answer counts) |
| Docs quickstart | `src/app/docs/quickstart/page.tsx` | "Create an account" as step one, which cannot be done with sign-ups paused | With sign-ups paused, step one first says so and links to the waitlist | The page's opening sentence and its description still begin "Create an account" |
| Support | `src/app/support/page.tsx` | One answer begins "Create an account" | Nothing yet | The same |
| Sign-in | `src/components/auth/SignInForm.tsx` | "Create an account" as the link for someone new, with sign-ups paused | "Join the waitlist" (R17.2) | The card to `v5-signin-card-*` |
| Waitlist | `src/config/waitlist.ts` | No word for someone whose sign-in found no account | "That sign-in has no Loki account yet" (R17.2) | The follow-up pages to their sheets |
| Onboarding | `src/app/onboarding/page.tsx` | Opened on a form | A welcome first (R17.2) | Steps 1 to 4 to their sheets |
| Signed out | `src/app/signed-out/page.tsx` | Did not exist: signing out ended on the sign-in form | "See you soon" (R17.2) | — |
| Not found | `src/app/not-found.tsx` | One way on | "Go home", "Search the docs", "Tell us where it was" | "Tell us" opening the report sheet, not a page |
| Social picture | `src/app/opengraph-image.tsx` | "Free while in beta · Open source" | Nothing: the picture is made when the site is built, so it cannot follow the sign-ups switch | Decide its words for both states |
| In-app labels | all of `src/` | "engine", "provider", "Your computer", "the box" | None left (the wording test holds each at zero, R3) | — |
| Download, Changelog, Releases, Docs (other pages), Investors, legal pages, Fleet profiles, emails | — | Searched: none of the ruled-out claims | — | A read of each, as a first-time visitor |

## The code is closed and the site says it is open (11 Dec)

GitHub hides the organisation from anyone not signed in, and the PRD (5.12)
says the code is to stay closed. Found by opening the pages signed out:

| Where | What it says | Done |
|---|---|---|
| Footer, Support, Privacy, Docs quickstart, Changelog | Links to GitHub issues, pull requests and the organisation, each a 404 for a visitor | Removed or replaced with Get help and the contact address; a guard keeps it so (`no-links-to-the-hidden-org`) |
| Landing, first line (`MARKETING_POSITIONING` in `src/config/brand.ts`) and the social picture | "Free while in beta · Open source" | **For G** (decision 11) |
| The block that ends each public page (`FINAL_CTA.note`) | "Open source under the MIT licence" | **For G** |
| License page | "Loki is released under the MIT License", linking a file no visitor can open | **For G** |
| `/take` (`src/app/take/page.tsx`, `src/config/open-source-starters.ts`) | "Start your own copy of an open-source Bitbaum project … MIT, no permission needed" | **For G** |
| Whitepaper (`content/whitepaper.md`) | "Because Loki is MIT-licensed, running it on your own infrastructure is possible" | **For G** |
| Download, "For developers" (`DESKTOP_DOWNLOAD.developer.buildFromSource`) | A `git clone` of the repository | **For G** |

## What a read still has to check

Features, names, prices, the AI tools named, Loki Cloud, the PRD feature,
auto mode and handed-over PRDs: whether each page says only what is true
today (PRD section 1, "True today vs after the work"). A search cannot tell.
