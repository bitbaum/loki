/**
 * A site Loki writes for someone (lib/sites/build-run.ts): their first one,
 * free, and the changes they ask for after. Loki's server writes it as data
 * (a sitekit spec, ADR-0001) with one model call per page. No agent and no
 * shell run on anyone's words, so a newcomer needs no builder of their own and
 * nobody has to approve it first.
 *
 * Every number that bounds what this costs is here, and every sentence the
 * person reads about it.
 */

export const FIRST_SITE = {
  /** Sites an account (not the operator) may have Loki write. "First site free." */
  sitesPerAccount: 1,
  /** Changes asked of Loki per site, for an account that is not the operator. */
  changesPerSite: 12,
  /** Builds (first sites and changes) across every account in a day: the
   *  ceiling on what a burst of sign-ups can cost. */
  buildsPerDay: 150,
  /** Of those, at most this many for one account: a first site and all its
   *  changes fit, and nobody can use up everyone's day. */
  buildsPerAccountPerDay: 20,
  /** At most this many pages in a site Loki writes. */
  maxPages: 4,
  /** What a person may type: long enough for a real description. */
  wordsMin: 12,
  wordsMax: 4000,
  /** A build that has said nothing for this long is over (the server restarted). */
  staleMinutes: 6,
} as const;

export const FIRST_SITE_COPY = {
  title: "New website",
  lead: "Say what it is for. Loki writes it while you watch, and you can change anything by saying so.",
  free: "Your first site is free.",
  wordsLabel: "What is it, and who is it for?",
  wordsHint:
    "Your own words. Prices, opening hours or an address only if you write them: Loki never makes those up.",
  nameLabel: "Its name",
  start: "Build it",
  examples: [
    {
      label: "A cocktail bar",
      name: "Flux",
      words:
        "Flux is a small cocktail bar on Langstrasse 120 in Zurich. Open Wednesday to Saturday, 18:00 to 02:00. House cocktails CHF 16, beer CHF 7. DJ nights on Fridays. Groups of 6 or more book a table by emailing hello@flux-bar.ch.",
    },
    {
      label: "A hair salon",
      name: "Studio Agata",
      words:
        "Studio Agata is my hair salon in Zurich Wiedikon. Cuts, colour and styling for women and men. Appointments by phone on 044 123 45 67, Tuesday to Saturday. I want people to see what I do and call me.",
    },
    {
      label: "A tutoring service",
      name: "Maths with Lena",
      words:
        "I tutor maths for secondary school students in Bern, in person or online. I help with exam preparation and homework. Parents can write to lena@example.ch to book a first lesson.",
    },
  ],
  orExample: "Or start from an example:",
  starting: "Starting…",
  tooShort: "A sentence or two more, so Loki has something to build from.",
  signInFirst: "Sign in, and Loki builds it on your account.",

  watchTitle: "Building",
  watchDone: "is here.",
  watchFailed: "stopped before it was finished.",
  stoppedEmpty: "There is nothing on it yet. Try again, and Loki writes it from your words.",
  unwrittenLead: "There is nothing on it yet. Say below what it is for, and Loki writes it.",
  stoppedPartly:
    "What is there so far is in the preview. Try again, and Loki writes it once more from your words.",
  changeFailedLead:
    "Your last change was not made, so the site is as it was. It did not use up a change.",
  retrying: "Starting again…",
  retryFailed: "That did not start. Try again in a minute.",
  noRetry: "This site has no stopped build to try again. Ask for a change instead.",
  notWritten: "Nothing is written on this site yet, so there is nothing to put online.",
  publishFailed: "That did not go online. Try again in a minute.",
  watchLead: "Loki is writing it from your words, one page at a time. Watch it appear.",
  doneLead: "Look around it. Change anything by saying so. When it feels right, put it online.",
  onlineLead: "It is on the internet. Send the link to someone.",
  yourWords: "Your words",
  changingLead: "Loki is making your change. The preview shows it the moment it is done.",
  suggestions: [
    "Make it darker",
    "Shorter, punchier text",
    "Add a page about us",
    "Warmer colours",
  ],
  version: (n: number) => `v${n}`,
  retry: "Try again",
  previewLabel: "Preview",
  phone: "Phone",
  computer: "Computer",
  openPreview: "Open the preview",
  changeLabel: "Change something",
  changeHint: "For example: “Make it darker”, “Add our opening hours: Tue–Sat 18:00–02:00”.",
  changeSend: "Change it",
  changing: "Changing…",
  changesLeft: (n: number) =>
    n === 1 ? "1 change left on this site." : `${n} changes left on this site.`,
  noChangesLeft:
    "No changes left on this site from Loki. You can still edit it yourself once it is its own project.",

  contactTitle: "Phone, email, address and hours",
  contactNone: "Visitors cannot reach you yet",
  contactLead:
    "Fill in what you want visitors to use. It goes on the site exactly as you write it. Empty a field to take it off.",
  contactPhone: "Phone",
  contactEmail: "Email",
  contactAddress: "Address",
  contactHours: "Opening hours, one line each",
  contactHoursHint: "Tue–Fri 09:00–18:30",
  contactSave: "Put it on the site",
  contactSaving: "Saving…",
  contactSaved: "It is on the preview.",
  contactFailed: "That did not save. Try again.",

  publish: "Put it online",
  publishing: "Putting it online…",
  published: "It is online",
  republish: "Put this version online",
  publicAt: "Anyone can open it at",
  copyLink: "Copy the link",
  copied: "Copied",
  privateNote:
    "Until you put it online, the preview is a private link: only people you send it to can open it, and search engines never see it.",

  versionsTitle: "Versions",
  undo: "Go back to this one",

  graduateTitle: "Make it its own project",
  graduateLead:
    "When you need accounts, bookings, or a shop, export your site to a private repository on your GitHub account. This keeps its versions as code you can take to another host.",
  graduateDb: "It will need a database",
  graduateDbHint:
    "Include files to set up a database later. You choose where it runs. This step creates no database or server.",
  graduateGo: "Create private GitHub repository",
  graduating: "Making the repository…",
  graduated: "It has its own repository",
  graduatedLead:
    "Every version is a commit. From here, changes are code: open the project to keep building it with an agent on your own computer or builder.",
  needGithub: "Loki makes it on your GitHub, so connect GitHub first.",
  openRepo: "Open the repository",
  openProject: "Open the project",

  limitSites:
    "This account already has its free site. Open it to keep changing it, or make it its own project.",
  limitDay:
    "Loki has reached its limit on what it spends on websites in one day. Try again tomorrow with the same words.",
  limitAccountDay:
    "You have asked Loki for a lot of building today. It goes on tomorrow. Your words are kept on this page.",
  spendLimit:
    "Loki has used up what it may spend on AI for now. Your words are kept. Try again later today or tomorrow.",
  noModel: "No AI answered just now. Your words are kept. Try again in a minute.",
  unusable:
    "The AI answered, but nothing it wrote could be used. Your words are kept. Try again in a minute.",
  broke:
    "Something went wrong on Loki's side while it was writing. Your words are kept. Try again.",
  stale: "The server restarted while Loki was writing. Your words are kept. Try again.",
  demo: "The demo cannot build sites.",
} as const;

/** The steps a first build goes through, in order, as the watch page lists them. */
export const FIRST_SITE_STEPS = {
  read: "Reading your words",
  plan: "Choosing the pages and the look",
  page: (title: string) => `Writing “${title}”`,
  check: "Checking every page opens",
  done: "Ready",
  change: "Making your change",
} as const;
