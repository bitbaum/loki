/**
 * The interface language: which languages exist, how one is chosen, and which
 * way its text runs (redesign PRD 2.10, item R3.1).
 *
 * English is the only language with a catalogue today, so English is what
 * every reader gets. The others are listed in the order the PRD translates
 * them, each in its own name, and become available one by one; a language
 * with no catalogue is never offered and never chosen, so nobody lands on a
 * page of keys. What Loki ANSWERS in is a separate thing (lib/loki/
 * answer-language): that follows the person's own words already.
 *
 * Pure. The root layout reads the cookie and the browser's list and asks
 * `pickLanguage`; `lang` and `dir` on <html> come from the answer.
 */
export type Language = {
  /** BCP 47. */
  code: string;
  /** In its own name, as a chooser lists it. */
  name: string;
  dir: "ltr" | "rtl";
  /** It has a catalogue and can be chosen. */
  available: boolean;
};

export const LANGUAGES: readonly Language[] = [
  { code: "en", name: "English", dir: "ltr", available: true },
  { code: "de", name: "Deutsch", dir: "ltr", available: false },
  { code: "fr", name: "Français", dir: "ltr", available: false },
  { code: "it", name: "Italiano", dir: "ltr", available: false },
  { code: "es", name: "Español", dir: "ltr", available: false },
  { code: "pt", name: "Português", dir: "ltr", available: false },
  { code: "zh-Hans", name: "简体中文", dir: "ltr", available: false },
  { code: "ja", name: "日本語", dir: "ltr", available: false },
  { code: "ko", name: "한국어", dir: "ltr", available: false },
  { code: "hi", name: "हिन्दी", dir: "ltr", available: false },
  { code: "ar", name: "العربية", dir: "rtl", available: false },
];

export const DEFAULT_LANGUAGE = "en";
/** Where a signed-out person's choice is kept. */
export const LANGUAGE_COOKIE = "loki-lang";
/** The stored choice that means "whatever the browser asks for". */
export const FOLLOW_BROWSER = "auto";

/**
 * Two test languages for the walk (R18), never offered to a person and never
 * accepted in production: English text on a mirrored page, to find what does
 * not mirror; and English made longer, to find what is cut off.
 */
export const PSEUDO_RTL = "en-XB";
/** English made about 40% longer (lib/i18n/messages), to find what is cut off. */
export const PSEUDO_LONG = "en-XA";

const byCode = (code: string) => LANGUAGES.find((l) => l.code.toLowerCase() === code.toLowerCase());

/** "de-CH" → "de"; "zh-CN" and "zh-Hans-CN" → "zh-Hans"; unknown → null. */
function match(tag: string, usable: readonly Language[]): Language | null {
  const t = tag.trim().toLowerCase();
  if (!t) return null;
  const exact = usable.find((l) => l.code.toLowerCase() === t);
  if (exact) return exact;
  const [base, ...rest] = t.split("-");
  if (base === "zh" && !rest.includes("hant") && !["tw", "hk", "mo"].some((r) => rest.includes(r)))
    return usable.find((l) => l.code === "zh-Hans") ?? null;
  return usable.find((l) => l.code.toLowerCase() === base) ?? null;
}

/** The browser's list ("de-CH,de;q=0.9,en;q=0.8"), most wanted first. */
export function acceptedLanguages(header: string | null | undefined): string[] {
  return (header ?? "")
    .split(",")
    .map((part) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      const weight = q ? Number(q.slice(2)) : 1;
      return { tag: tag?.trim() ?? "", weight: Number.isFinite(weight) ? weight : 0 };
    })
    .filter((x) => x.tag && x.tag !== "*" && x.weight > 0)
    .sort((a, b) => b.weight - a.weight)
    .map((x) => x.tag);
}

/**
 * The language of the page. The person's own choice first (the account's,
 * then this browser's cookie), then the browser's list, then English. Only a
 * language that has a catalogue is ever returned.
 */
export function pickLanguage(input: {
  /** Saved on the account; null when signed out or never chosen. */
  account?: string | null;
  /** This browser's cookie. */
  cookie?: string | null;
  /** The Accept-Language header. */
  acceptLanguage?: string | null;
  /** True only outside production: the test languages are accepted. */
  allowPseudo?: boolean;
  languages?: readonly Language[];
}): { code: string; dir: "ltr" | "rtl"; from: "account" | "cookie" | "browser" | "default" } {
  const usable = (input.languages ?? LANGUAGES).filter((l) => l.available);
  for (const [from, value] of [
    ["account", input.account],
    ["cookie", input.cookie],
  ] as const) {
    if (!value || value === FOLLOW_BROWSER) continue;
    if (input.allowPseudo && value === PSEUDO_RTL) return { code: PSEUDO_RTL, dir: "rtl", from };
    if (input.allowPseudo && value === PSEUDO_LONG) return { code: PSEUDO_LONG, dir: "ltr", from };
    const chosen = match(value, usable);
    if (chosen) return { code: chosen.code, dir: chosen.dir, from };
  }
  for (const tag of acceptedLanguages(input.acceptLanguage)) {
    const wanted = match(tag, usable);
    if (wanted) return { code: wanted.code, dir: wanted.dir, from: "browser" };
  }
  const fallback = byCode(DEFAULT_LANGUAGE)!;
  return { code: fallback.code, dir: fallback.dir, from: "default" };
}

/** What a chooser lists: the languages that can be chosen, each in its own name. */
export function offeredLanguages(languages: readonly Language[] = LANGUAGES): Language[] {
  return languages.filter((l) => l.available);
}
