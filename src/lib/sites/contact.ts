/**
 * How visitors reach a business from its site: phone, email, address, hours.
 *
 * These are facts, so no model touches them. The owner types them (or their
 * agent passes them on) and `applyContact` puts them into the site's data as
 * written: a call and a mail button in the opening, the address where a map
 * link and the hours stand, the rest as a short list. The same details applied
 * twice give the same site, and an emptied field takes its text away again.
 *
 * Pure: first-site.ts saveSiteContact reads and writes the versions.
 */
import type { SitePage, SiteSection, SiteSpec } from "@bitbaum/sitekit";
import { z } from "zod";

export type SiteContact = { phone?: string; email?: string; address?: string; hours?: string[] };
export type ContactField = keyof SiteContact;
export const CONTACT_FIELDS: readonly ContactField[] = ["phone", "email", "address", "hours"];

const line = (max: number) =>
  z
    .string()
    .max(max)
    .transform((s) => s.replace(/\s+/g, " ").trim());

/** What a person may save. An empty string clears the field. */
export const siteContactSchema = z.object({
  phone: line(40)
    .refine((s) => s === "" || /^\+?[\d\s()./-]{6,}$/.test(s), "Write the phone number in digits.")
    .optional(),
  email: line(120)
    .refine(
      (s) => s === "" || z.email().safeParse(s).success,
      "That email address is not complete.",
    )
    .optional(),
  address: line(200).optional(),
  hours: z
    .array(line(80))
    .max(8)
    .transform((list) => list.filter(Boolean))
    .optional(),
});

type Labels = {
  contact: string;
  visit: string;
  phone: string;
  email: string;
  hours: string;
  call: (phone: string) => string;
  write: string;
};

const LABELS: Record<string, Labels> = {
  en: {
    contact: "Contact",
    visit: "Where to find us",
    phone: "Phone",
    email: "Email",
    hours: "Opening hours",
    call: (p) => `Call ${p}`,
    write: "Send an email",
  },
  de: {
    contact: "Kontakt",
    visit: "So finden Sie uns",
    phone: "Telefon",
    email: "E-Mail",
    hours: "Öffnungszeiten",
    call: (p) => `${p} anrufen`,
    write: "E-Mail schreiben",
  },
  fr: {
    contact: "Contact",
    visit: "Où nous trouver",
    phone: "Téléphone",
    email: "E-mail",
    hours: "Horaires",
    call: (p) => `Appeler le ${p}`,
    write: "Envoyer un e-mail",
  },
  it: {
    contact: "Contatti",
    visit: "Dove trovarci",
    phone: "Telefono",
    email: "E-mail",
    hours: "Orari",
    call: (p) => `Chiama ${p}`,
    write: "Invia un'e-mail",
  },
  es: {
    contact: "Contacto",
    visit: "Dónde estamos",
    phone: "Teléfono",
    email: "Correo",
    hours: "Horario",
    call: (p) => `Llamar al ${p}`,
    write: "Enviar un correo",
  },
};

const labelsFor = (lang: string): Labels => LABELS[lang.slice(0, 2).toLowerCase()] ?? LABELS.en;
const every = (pick: (l: Labels) => string) => new Set(Object.values(LABELS).map(pick));
const CONTACT_HEADINGS = every((l) => l.contact);
const PHONE_TERMS = every((l) => l.phone);
const EMAIL_TERMS = every((l) => l.email);
const HOURS_TERMS = every((l) => l.hours);

const SOON = /coming soon|folgt|demnächst|bientôt|prossimamente|próximamente/i;
const ASKS_HOURS =
  /\bopen|\bhours|öffnungszeit|geöffnet|offen|ouvert|horaire|orari|apert|horario|abiert/i;
const ASKS_ADDRESS = /\bwhere|address|adresse|\bwo\b|\boù\b|\bdove\b|indirizzo|dónde|dirección/i;

/** "+41 (0)44 123 45 67" → "tel:+41441234567" */
export function telHref(phone: string): string {
  const digits = phone.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
  return `tel:${digits}`;
}

/** The short list this file writes: our heading, and only our terms. */
function isContactList(s: SiteSection): s is Extract<SiteSection, { kind: "definitions" }> {
  return (
    s.kind === "definitions" &&
    CONTACT_HEADINGS.has(s.heading ?? "") &&
    s.items.every(
      (i) => PHONE_TERMS.has(i.term) || EMAIL_TERMS.has(i.term) || HOURS_TERMS.has(i.term),
    )
  );
}

const said = (s: string | undefined) => (s && !SOON.test(s) ? s : undefined);

/** The details the site has now, in the places a visitor can act on them. */
export function contactOf(spec: SiteSpec): SiteContact {
  const sections = spec.pages.flatMap((p) => p.sections);
  const location = sections.find((s) => s.kind === "contact")?.locations[0];
  const list = sections.find(isContactList)?.items ?? [];
  const term = (set: Set<string>) => list.find((i) => set.has(i.term))?.detail;
  const links = sections.flatMap((s) =>
    s.kind === "hero" ? (s.actions ?? []) : s.kind === "feature" && s.cta ? [s.cta] : [],
  );
  const link = (scheme: string) =>
    links.find((a) => a.href.toLowerCase().startsWith(scheme))?.href.slice(scheme.length);
  const phone = said(location?.phone) ?? term(PHONE_TERMS) ?? link("tel:");
  const email = term(EMAIL_TERMS) ?? link("mailto:")?.split("?")[0];
  const address = said(location?.address);
  const hours = (location?.hours ?? term(HOURS_TERMS)?.split("; ") ?? []).filter(said);
  return {
    ...(phone ? { phone } : {}),
    ...(email ? { email } : {}),
    ...(address ? { address } : {}),
    ...(hours.length ? { hours } : {}),
  };
}

/**
 * What a visitor cannot find anywhere on the site. A number or a time written
 * in a sentence counts as found: asking for it again would be noise.
 */
export function missingContact(spec: SiteSpec): ContactField[] {
  const has = contactOf(spec);
  const text = JSON.stringify(spec.pages);
  return CONTACT_FIELDS.filter((f) => {
    if (has[f]?.length) return false;
    if (f === "phone") return !/(?:\+|\b0)\d[\d\s()./-]{7,}\d/.test(text);
    if (f === "email") return !/[^\s"@]+@[^\s"@]+\.[a-z]{2,}/i.test(text);
    if (f === "hours") return !/\b\d{1,2}[:.]\d{2}\b.{1,12}\b\d{1,2}[:.]\d{2}\b/.test(text);
    return true;
  });
}

/** The details as sentences, for the checker that only keeps what the owner said. */
export function contactFacts(contact: SiteContact): string {
  return [
    contact.phone && `Phone: ${contact.phone}`,
    contact.email && `Email: ${contact.email}`,
    contact.address && `Address: ${contact.address}`,
    contact.hours?.length && `Opening hours: ${contact.hours.join("; ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * "When are you open? Coming soon." gets its answer once there is one, and a
 * line that only said "coming soon" goes.
 */
function answerSoon(section: SiteSection, contact: SiteContact): SiteSection | null {
  const answer = (topic: string): string | undefined =>
    ASKS_HOURS.test(topic)
      ? contact.hours?.join("; ")
      : ASKS_ADDRESS.test(topic)
        ? contact.address
        : undefined;
  const keep = (lines: string[]) => lines.filter((l) => !(SOON.test(l) && answer(l)));
  switch (section.kind) {
    case "faq":
      return {
        ...section,
        items: section.items.map((i) =>
          SOON.test(i.answer) ? { ...i, answer: answer(i.question) ?? i.answer } : i,
        ),
      };
    case "definitions":
      return {
        ...section,
        items: section.items.map((i) =>
          SOON.test(i.detail) ? { ...i, detail: answer(i.term) ?? i.detail } : i,
        ),
      };
    case "hero":
      return { ...section, lead: keep(section.lead) };
    case "prose": {
      const paragraphs = keep(section.paragraphs);
      return paragraphs.length ? { ...section, paragraphs } : null;
    }
    default:
      return section;
  }
}

/** The site with exactly these details: what is left out is taken off. */
export function applyContact(spec: SiteSpec, contact: SiteContact, lang: string): SiteSpec {
  const t = labelsFor(lang);
  const { phone, email, address } = contact;
  const hours = contact.hours?.length ? contact.hours : undefined;

  let placed = false;
  const pages: SitePage[] = spec.pages.map((page) => {
    const sections: SiteSection[] = [];
    for (const old of page.sections) {
      if (isContactList(old)) continue;
      const s = answerSoon(old, contact);
      if (!s) continue;
      if (s.kind !== "contact" || placed) {
        sections.push(s);
        continue;
      }
      placed = true;
      const [first, ...others] = s.locations;
      const locations = address
        ? [
            {
              name: first.name,
              ...(first.note ? { note: first.note } : {}),
              address,
              ...(phone ? { phone } : {}),
              ...(hours ? { hours } : {}),
            },
            ...others,
          ]
        : others;
      if (locations.length) sections.push({ ...s, locations });
    }
    return { ...page, sections };
  });

  const home = pages[0];
  const items = [
    ...(phone && !address ? [{ term: t.phone, detail: phone }] : []),
    ...(email ? [{ term: t.email, detail: email }] : []),
    ...(hours && !address ? [{ term: t.hours, detail: hours.join("; ") }] : []),
  ];
  if (address && !placed)
    home.sections.push({
      kind: "contact",
      heading: t.visit,
      locations: [
        {
          name: spec.chrome.name,
          address,
          ...(phone ? { phone } : {}),
          ...(hours ? { hours } : {}),
        },
      ],
    });

  if (items.length) {
    // Always just above the address, or last: saving twice moves nothing.
    const at = home.sections.findIndex((s) => s.kind === "contact");
    home.sections.splice(at === -1 ? home.sections.length : at, 0, {
      kind: "definitions",
      heading: t.contact,
      items,
    });
  }

  const hero = home.sections[0];
  if (hero?.kind === "hero") {
    const old = hero.actions ?? [];
    // Its own label stays while the number or address behind it does.
    const button = (href: string, label: string) =>
      old.find((a) => a.href === href) ?? { href, label };
    const actions = [
      ...(phone ? [button(telHref(phone), t.call(phone))] : []),
      ...(email ? [button(`mailto:${email}`, t.write)] : []),
      ...old.filter((a) => !/^(tel|mailto):/i.test(a.href)),
    ].slice(0, 3);
    const { actions: _old, ...rest } = hero;
    home.sections[0] = { ...rest, ...(actions.length ? { actions } : {}) };
  }
  // A page whose only content was the address that went has nothing to show.
  return { ...spec, pages: pages.filter((p, i) => i === 0 || p.sections.length > 0) };
}
