/**
 * The waitlist's words (lib/waitlist.ts holds the rules they promise).
 *
 * The privacy line under the form and the /privacy#waitlist section are the
 * final text written for the launch (Causius, 2026-12-06), verbatim: the
 * "Under the form" and "Privacy page, section Waitlist" parts of the brief,
 * nothing else from it. Change them only with a new text from Causius.
 */

export const WAITLIST_PRIVACY_HREF = "/privacy#waitlist";

/**
 * The honeypot's field name: a plausible field a person never sees. Here, not
 * in lib/waitlist.ts, because the form (a client component) needs it and that
 * file imports node:crypto, which a browser bundle cannot take.
 */
export const WAITLIST_HONEYPOT_FIELD = "website";

/** Under the form. The link text closes the sentence. */
export const WAITLIST_PRIVACY_LINE = {
  en: {
    text: "We'll only use your email (and name or use case, if you give them) to invite you when sign-up reopens. Stored in Germany, never sold or shared beyond our email sender, deleted whenever you ask.",
    link: "Privacy",
  },
  de: {
    text: "Wir nutzen deine E-Mail (und Name oder Anwendungsfall, falls angegeben) nur, um dich einzuladen, sobald die Anmeldung wieder offen ist. Gespeichert in Deutschland, nie verkauft oder weitergegeben (ausser an unseren E-Mail-Versanddienst), jederzeit auf Wunsch gelöscht.",
    link: "Datenschutz",
  },
} as const;

export type WaitlistLocale = keyof typeof WAITLIST_PRIVACY_LINE;

/** German when the browser asks for German before English; English otherwise. */
export function waitlistLocale(acceptLanguage: string | null | undefined): WaitlistLocale {
  if (!acceptLanguage) return "en";
  const ranked = acceptLanguage
    .split(",")
    .map((part, i) => {
      const [tag, ...params] = part.trim().toLowerCase().split(";");
      const q = params.find((p) => p.trim().startsWith("q="));
      return { tag, q: q ? Number(q.trim().slice(2)) || 0 : 1, i };
    })
    .filter((x) => x.tag)
    .sort((a, b) => b.q - a.q || a.i - b.i);
  for (const { tag } of ranked) {
    if (tag === "de" || tag.startsWith("de-")) return "de";
    if (tag === "en" || tag.startsWith("en-")) return "en";
  }
  return "en";
}

/** The /privacy#waitlist section, one paragraph per language. */
export const WAITLIST_PRIVACY_SECTION = {
  en: "When you join the Loki waitlist, we collect your email address and, if you choose, your name and what you'd like to use Loki for. We send you one email to confirm your address (double opt-in). When you confirm, we record the time so we can show you agreed. We use this data only to invite you when sign-up reopens. It's stored in Loki's own database on a server operated by Hetzner Online GmbH in Germany, which processes it on our behalf. Our emails are sent by Resend, Inc. in the USA, which also acts on our behalf; transfers to the USA are protected by standard contractual clauses or the EU-US and Swiss-US Data Privacy Framework. We never sell or share it with anyone else. We delete your data once you've been invited and signed up, or at the latest after 12 months, and immediately if you ask. You can ask to see, correct or delete your data, or withdraw your consent, at any time by writing to privacy@orangecat.ch or using the link in any of our emails. Withdrawing doesn't affect anything we did before. You can also complain to the Swiss Federal Data Protection and Information Commissioner (FDPIC) or to the data protection authority where you live. Controller: Loki, operated by Cato (Zurich, Switzerland), contact privacy@orangecat.ch. Legal basis: your consent (Art. 6(1)(a) GDPR). Under Swiss law (revFADP/nDSG) we process the data transparently and only for this purpose.",
  de: "Wenn du dich auf die Loki-Warteliste setzt, erfassen wir deine E-Mail-Adresse und, falls du willst, deinen Namen und wofür du Loki nutzen möchtest. Wir schicken dir eine E-Mail, um deine Adresse zu bestätigen (Double-Opt-in). Bei der Bestätigung speichern wir den Zeitpunkt als Nachweis deiner Einwilligung. Wir nutzen diese Daten nur, um dich einzuladen, sobald die Anmeldung wieder offen ist. Sie liegen in Lokis eigener Datenbank auf einem Server der Hetzner Online GmbH in Deutschland, die sie in unserem Auftrag verarbeitet. Unsere E-Mails verschickt Resend, Inc. in den USA, ebenfalls in unserem Auftrag; die Übermittlung in die USA ist durch Standardvertragsklauseln bzw. das EU-US- und Swiss-US-Data-Privacy-Framework abgesichert. Wir verkaufen sie nie und geben sie an niemanden sonst weiter. Wir löschen deine Daten, sobald du eingeladen wurdest und dich angemeldet hast, spätestens aber nach 12 Monaten, und sofort, wenn du es verlangst. Du kannst jederzeit Auskunft, Berichtigung oder Löschung verlangen oder deine Einwilligung widerrufen: schreib an privacy@orangecat.ch oder nutze den Link in unseren E-Mails. Der Widerruf gilt für die Zukunft. Du kannst dich auch beim Eidgenössischen Datenschutz- und Öffentlichkeitsbeauftragten (EDÖB) oder bei der Datenschutzbehörde deines Wohnorts beschweren. Verantwortlich: Loki, betrieben von Cato (Zürich, Schweiz), Kontakt privacy@orangecat.ch. Rechtsgrundlage: deine Einwilligung (Art. 6 Abs. 1 lit. a DSGVO). Nach Schweizer Recht (nDSG) bearbeiten wir die Daten transparent und nur für diesen Zweck.",
} as const;

/** The page's own words. One heading, one sentence, one button. */
export const WAITLIST_COPY = {
  title: "Join the Loki waitlist",
  description: "Sign-up is paused for now. Leave your email, and we'll invite you when it reopens.",
  /**
   * For someone who tried to sign in and has no account (redesign PRD 6.1.1
   * "Found live" item 5): said in place of the general sentence, so the page
   * answers what just happened.
   */
  noAccountDescription:
    "That sign-in has no Loki account yet. Loki isn't taking new accounts for a little while: leave your email and we'll invite you as soon as it reopens.",
  emailLabel: "Email",
  emailPlaceholder: "you@example.com",
  /** The honeypot's label: a person never sees it. */
  trapLabel: "Leave this empty",
  failed: "That didn't go through. Please try again.",
  failedOffline: "That didn't go through. Check your connection and try again.",
  /** On the landing, beside "Already have an account? Sign in". */
  exploreDemo: "Explore the demo",
  nameLabel: "Name (optional)",
  useCaseLabel: "What would you like Loki to build? (optional)",
  useCasePlaceholder: "A website for my bakery…",
  submit: "Join the waitlist",
  submitting: "Joining…",
  haveAccount: "Already have an account?",
  signIn: "Sign in",
  sentTitle: "Check your inbox",
  sentBody:
    "We sent a link to confirm your address. Click it and you're on the list. If nothing arrives in a few minutes, look in your spam folder.",
  confirmTitle: "Confirm your address",
  confirmBody: "One click and you're on the waitlist.",
  confirmButton: "Confirm my address",
  confirmedTitle: "You're on the list",
  confirmedBody:
    "We'll email you when sign-up reopens. Until then, that's the only email you'll get.",
  /** On the landing, for a browser that already did it (lib/visitor-memory). */
  askedBody: "Click the link we sent you, and you're on the list.",
  otherEmail: "Use another email",
  welcomeBack: "Welcome back",
  welcomeBackBody: "Sign in to go on where you stopped.",
  confirmFailedTitle: "This link no longer works",
  confirmFailedBody:
    "It may have expired, or the address was deleted from the waitlist. You can join again in a few seconds.",
  joinAgain: "Join the waitlist",
  leaveTitle: "Delete your address?",
  leaveBody: "This removes your email, and anything you told us, from the waitlist right away.",
  leaveButton: "Delete my address",
  leaveNote: "Changed your mind? Close this page, and you'll stay on the list.",
  leftTitle: "Your address is deleted",
  leftBody: "It's no longer on the Loki waitlist. You won't hear from us again.",
  missingTokenTitle: "This link is incomplete",
  missingTokenBody:
    "Open the link from the email again, or copy the whole address into your browser.",
} as const;
