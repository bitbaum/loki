/**
 * What a sender is told about their report — ONE table of stages and ONE copy
 * file, in the sender's language. Read by the status page (claim-feedback and
 * /my-feedback), the mails, and the widget's confirmation.
 *
 * It does not invent a second status vocabulary: the stages that exist for a
 * build request (building, ready, declined — config/build-requests.ts) keep
 * their meaning and, in English, their words. Stages only a report has
 * (received, approved, live, delayed) are added here and nowhere else.
 *
 * Reporter-safe words only: no run, repo, branch, PR, error or cost. Nothing
 * promises a time. A failed build is never shown as failed — "taking longer
 * than expected, the site's builder has been told" (`delayed`).
 */
import { BUILD_REQUEST_COPY } from "@/config/build-requests";
import type { DeclineReason } from "@/lib/feedback/decision-link";

export const FEEDBACK_LANGS = ["en", "de", "it", "fr"] as const;
export type FeedbackLang = (typeof FEEDBACK_LANGS)[number];

/** The steps of the stepper, in order. */
export const FEEDBACK_STEPS = ["received", "approved", "building", "ready", "live"] as const;
export type FeedbackStep = (typeof FEEDBACK_STEPS)[number];
/** Every stage a report can be in: the steps, plus the two ways off the path. */
export type FeedbackStage = FeedbackStep | "declined" | "delayed";

/** Mail goes out at these stages (received is the receipt-mail's). */
export const MAILED_STAGES: readonly FeedbackStage[] = [
  "received",
  "approved",
  "ready",
  "live",
  "declined",
];

type Words = { title: string; body: string };

export const STAGE_COPY: Record<FeedbackStage, Record<FeedbackLang, Words>> = {
  received: {
    en: {
      title: "Received",
      body: "Your note is with the person who runs this site. This page updates by itself when it is approved, built or declined.",
    },
    de: {
      title: "Erhalten",
      body: "Deine Nachricht liegt bei der Person, die diese Seite betreut. Diese Seite aktualisiert sich selbst, sobald sie freigegeben, umgesetzt oder abgelehnt ist.",
    },
    it: {
      title: "Ricevuto",
      body: "Il tuo messaggio è arrivato a chi gestisce questo sito. Questa pagina si aggiorna da sola quando viene approvato, realizzato o rifiutato.",
    },
    fr: {
      title: "Reçu",
      body: "Votre message est chez la personne qui gère ce site. Cette page se met à jour toute seule quand il est approuvé, réalisé ou refusé.",
    },
  },
  approved: {
    en: { title: "Approved", body: "It was approved and is being built now." },
    de: { title: "Freigegeben", body: "Es wurde freigegeben und wird jetzt umgesetzt." },
    it: { title: "Approvato", body: "È stato approvato e lo stiamo realizzando adesso." },
    fr: { title: "Approuvé", body: "Il a été approuvé et il est en cours de réalisation." },
  },
  building: {
    en: {
      title: "Being built",
      body: "The change is being made. Nothing on the live site changes until it has been checked and published.",
    },
    de: {
      title: "In Arbeit",
      body: "Die Änderung wird umgesetzt. Auf der Live-Seite ändert sich nichts, bis sie geprüft und veröffentlicht ist.",
    },
    it: {
      title: "In lavorazione",
      body: "La modifica è in corso. Sul sito pubblico non cambia nulla finché non è stata controllata e pubblicata.",
    },
    fr: {
      title: "En cours",
      body: "La modification est en cours. Rien ne change sur le site en ligne tant qu’elle n’est pas vérifiée et publiée.",
    },
  },
  ready: {
    en: {
      title: "Ready to see",
      body: "The change is ready. You can look at it with the link below; the live site is not changed until it is published.",
    },
    de: {
      title: "Bereit zum Ansehen",
      body: "Die Änderung ist fertig. Du kannst sie mit dem Link unten ansehen; die Live-Seite ändert sich erst nach der Veröffentlichung.",
    },
    it: {
      title: "Pronto da vedere",
      body: "La modifica è pronta. Puoi vederla con il link qui sotto; il sito pubblico non cambia finché non viene pubblicata.",
    },
    fr: {
      title: "Prêt à voir",
      body: "La modification est prête. Vous pouvez la voir avec le lien ci-dessous ; le site en ligne ne change qu’une fois publiée.",
    },
  },
  live: {
    en: { title: "Live", body: "The change is on the live site now." },
    de: { title: "Live", body: "Die Änderung ist jetzt auf der Live-Seite." },
    it: { title: "Online", body: "La modifica è ora sul sito pubblico." },
    fr: { title: "En ligne", body: "La modification est maintenant sur le site en ligne." },
  },
  declined: {
    // English: the same sentence a declined build request says (lane 1).
    en: { title: "Not this time", body: BUILD_REQUEST_COPY.declined.body },
    de: {
      title: "Diesmal nicht",
      body: "Eine Person hat deine Anfrage gelesen und sie diesmal nicht umgesetzt.",
    },
    it: {
      title: "Non questa volta",
      body: "Una persona ha letto la tua richiesta e questa volta non l’ha realizzata.",
    },
    fr: {
      title: "Pas cette fois",
      body: "Une personne a lu votre demande et ne l’a pas réalisée cette fois.",
    },
  },
  delayed: {
    en: {
      title: "Taking longer than expected",
      body: "This is taking longer than expected. The person who runs the site has been told.",
    },
    de: {
      title: "Dauert länger als gedacht",
      body: "Das dauert länger als erwartet. Die Person, die die Seite betreut, wurde informiert.",
    },
    it: {
      title: "Ci sta volendo più del previsto",
      body: "Sta richiedendo più tempo del previsto. La persona che gestisce il sito è stata avvisata.",
    },
    fr: {
      title: "Plus long que prévu",
      body: "Cela prend plus de temps que prévu. La personne qui gère le site a été prévenue.",
    },
  },
};

/** Said on the page while a request waits for the owner's morning (quiet hours). */
export const MORNING_NOTE: Record<FeedbackLang, string> = {
  en: "Requests are read in the morning.",
  de: "Anfragen werden morgens gelesen.",
  it: "Le richieste vengono lette al mattino.",
  fr: "Les demandes sont lues le matin.",
};

/** The reason chips, in the sender's words (never the owner's internal note). */
export const DECLINE_REASON_WORDS: Record<DeclineReason, Record<FeedbackLang, string>> = {
  "not-now": {
    en: "It is not planned for now.",
    de: "Das ist im Moment nicht eingeplant.",
    it: "Per ora non è in programma.",
    fr: "Ce n’est pas prévu pour le moment.",
  },
  "out-of-scope": {
    en: "It is not something this site can do.",
    de: "Das kann diese Seite nicht leisten.",
    it: "Non è qualcosa che questo sito può fare.",
    fr: "Ce n’est pas quelque chose que ce site peut faire.",
  },
  "needs-quote": {
    en: "It is bigger than a small change, so it needs a quote first. The site's owner will get back to you.",
    de: "Das ist mehr als eine kleine Änderung und braucht zuerst ein Angebot. Die Betreuerin oder der Betreuer meldet sich.",
    it: "È più di una piccola modifica e serve prima un preventivo. Chi gestisce il sito ti risponderà.",
    fr: "C’est plus qu’une petite modification et il faut d’abord un devis. La personne qui gère le site reviendra vers vous.",
  },
  duplicate: {
    en: "Someone already asked for this, so it is being handled with that request.",
    de: "Das hat schon jemand gewünscht und wird mit dieser Anfrage zusammen bearbeitet.",
    it: "Qualcuno l’ha già chiesto, quindi viene gestito insieme a quella richiesta.",
    fr: "Quelqu’un l’a déjà demandé, c’est donc traité avec cette demande.",
  },
};

export const MAIL_STRINGS: Record<
  FeedbackLang,
  { subject: Record<FeedbackStage, string>; open: string; delete: string; reason: string }
> = {
  en: {
    subject: {
      received: "We got your note",
      approved: "Your request was approved",
      building: "Your request is being built",
      ready: "Your change is ready to see",
      live: "Your change is live",
      declined: "About your request",
      delayed: "Your request is taking longer",
    },
    open: "See where it stands",
    delete: "Delete my request",
    reason: "Why",
  },
  de: {
    subject: {
      received: "Wir haben deine Nachricht",
      approved: "Deine Anfrage wurde freigegeben",
      building: "Deine Anfrage wird umgesetzt",
      ready: "Deine Änderung ist bereit zum Ansehen",
      live: "Deine Änderung ist live",
      declined: "Zu deiner Anfrage",
      delayed: "Deine Anfrage dauert länger",
    },
    open: "Stand ansehen",
    delete: "Meine Anfrage löschen",
    reason: "Warum",
  },
  it: {
    subject: {
      received: "Abbiamo ricevuto il tuo messaggio",
      approved: "La tua richiesta è stata approvata",
      building: "La tua richiesta è in lavorazione",
      ready: "La tua modifica è pronta da vedere",
      live: "La tua modifica è online",
      declined: "A proposito della tua richiesta",
      delayed: "La tua richiesta richiede più tempo",
    },
    open: "Vedi a che punto è",
    delete: "Elimina la mia richiesta",
    reason: "Perché",
  },
  fr: {
    subject: {
      received: "Nous avons reçu votre message",
      approved: "Votre demande a été approuvée",
      building: "Votre demande est en cours",
      ready: "Votre modification est prête à voir",
      live: "Votre modification est en ligne",
      declined: "À propos de votre demande",
      delayed: "Votre demande prend plus de temps",
    },
    open: "Voir où ça en est",
    delete: "Supprimer ma demande",
    reason: "Pourquoi",
  },
};

/** The sentence for a stage, with the decline reason after it when there is one. */
export function stageWords(
  stage: FeedbackStage,
  lang: FeedbackLang,
  reason?: DeclineReason | null,
): Words & { reason: string | null } {
  const w = STAGE_COPY[stage][lang];
  return {
    ...w,
    reason: stage === "declined" && reason ? DECLINE_REASON_WORDS[reason][lang] : null,
  };
}

/** Index in the stepper, or -1 for a stage off the path. */
export function stepIndex(stage: FeedbackStage): number {
  return (FEEDBACK_STEPS as readonly string[]).indexOf(stage);
}

/**
 * The language of a note: from its words (de/it/fr stop-words against en),
 * else the browser's Accept-Language, else English.
 */
const STOP: Record<Exclude<FeedbackLang, "en">, RegExp> = {
  de: /\b(und|der|die|das|nicht|ich|ist|ein|eine|mit|für|auf|wir|bitte|kann|möchte|wäre|statt|bei|auch|sie|zu)\b/gi,
  it: /\b(il|lo|la|gli|che|non|per|con|una|uno|sono|vorrei|anche|della|del|come|più|dei|nel|sul|grazie|ciao)\b/gi,
  fr: /\b(le|les|des|une|est|pas|pour|avec|dans|sur|je|nous|vous|bonjour|merci|aussi|mais|être|cette|ce)\b/gi,
};
const EN = /\b(the|and|is|to|of|a|in|it|for|on|that|with|this|please|should|can|would|not)\b/gi;

export function detectLang(text: string, acceptLanguage?: string | null): FeedbackLang {
  const t = text.slice(0, 600);
  const score = (re: RegExp) => (t.match(re) ?? []).length;
  const scores = {
    en: score(EN),
    de: score(STOP.de) + (/[äöüß]/i.test(t) ? 1 : 0),
    it: score(STOP.it),
    fr: score(STOP.fr) + (/[éèêàçùô]/i.test(t) ? 1 : 0),
  };
  const best = (Object.entries(scores) as [FeedbackLang, number][]).sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 2 && best[1] > scores.en) return best[0];
  if (best && best[0] === "en" && best[1] >= 2) return "en";
  const first = (acceptLanguage ?? "").split(",")[0]?.trim().slice(0, 2).toLowerCase();
  return (FEEDBACK_LANGS as readonly string[]).includes(first ?? "")
    ? (first as FeedbackLang)
    : "en";
}
