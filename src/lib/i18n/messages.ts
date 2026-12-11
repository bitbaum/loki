/**
 * The message catalogue and how it is read (redesign PRD 2.10, item R3.1).
 *
 * `messages/en.json` holds the English text, in the format `next-intl`
 * reads: nested groups, and ICU messages ("{name}", "{count, plural, one {#
 * item} other {# items}}", "{kind, select, a {…} other {…}}"). The PRD names
 * `next-intl` as the reader. It is not installed in this app (docs/walks/
 * 2026-12-redesign/R3.1), so this file reads the same catalogue with the
 * part of ICU the catalogue uses, on the platform's own Intl. Replacing it
 * with `next-intl` changes this file and components/i18n, and no caller:
 * the key and the values are what a caller gives either way.
 *
 * A key is typed from the English file, so a key English lacks does not
 * compile. Another language's missing key reads as English, never as a
 * blank or the key.
 *
 * Two test languages are derived from English, never offered to a person:
 * `en-XA` (long text: every sentence about 40% longer, to find what is cut
 * off) and `en-XB` (English on a mirrored page, lib/i18n/language).
 *
 * Pure.
 */
import en from "../../../messages/en.json";
import { PSEUDO_LONG } from "./language";

export type Catalogue = { readonly [key: string]: string | Catalogue };
type Values = Readonly<Record<string, string | number>>;

/** Every dotted path to a string in the English catalogue. */
type Paths<T> = {
  [K in keyof T & string]: T[K] extends string ? K : `${K}.${Paths<T[K]>}`;
}[keyof T & string];
export type MessageKey = Paths<typeof en>;

export const ENGLISH: Catalogue = en;
export { PSEUDO_LONG };

// ── The part of ICU the catalogue uses ───────────────────────────────────────
type Part =
  | { kind: "text"; text: string }
  | { kind: "value"; name: string }
  | { kind: "number" } // "#" inside a plural branch
  | { kind: "choice"; name: string; how: "plural" | "select"; branches: Record<string, Part[]> };

/** Parse a message. Throws on a message it cannot read: a catalogue is checked by a test, not at a click. */
export function parseMessage(message: string): Part[] {
  let i = 0;
  const parts = (inPlural: boolean, untilBrace: boolean): Part[] => {
    const out: Part[] = [];
    let text = "";
    const flush = () => {
      if (text) out.push({ kind: "text", text });
      text = "";
    };
    while (i < message.length) {
      const ch = message[i]!;
      if (ch === "}") {
        if (!untilBrace) throw new Error(`"${message}": a } with no {`);
        break;
      }
      if (ch === "#" && inPlural) {
        flush();
        out.push({ kind: "number" });
        i++;
      } else if (ch === "{") {
        flush();
        i++;
        const close = message.indexOf("}", i);
        const comma = message.indexOf(",", i);
        if (close === -1) throw new Error(`"${message}": a { that is never closed`);
        if (comma === -1 || close < comma) {
          out.push({ kind: "value", name: message.slice(i, close).trim() });
          i = close + 1;
          continue;
        }
        const name = message.slice(i, comma).trim();
        const second = message.indexOf(",", comma + 1);
        const how = message.slice(comma + 1, second).trim();
        if (second === -1 || (how !== "plural" && how !== "select"))
          throw new Error(`"${message}": only plural and select are read`);
        i = second + 1;
        const branches: Record<string, Part[]> = {};
        for (;;) {
          while (message[i] === " ") i++;
          if (message[i] === "}") break;
          const open = message.indexOf("{", i);
          if (open === -1) throw new Error(`"${message}": a branch with no {`);
          const label = message.slice(i, open).trim();
          i = open + 1;
          branches[label] = parts(how === "plural", true);
          if (message[i] !== "}")
            throw new Error(`"${message}": the branch "${label}" is never closed`);
          i++;
        }
        i++;
        if (!branches.other) throw new Error(`"${message}": no "other" branch`);
        out.push({ kind: "choice", name, how, branches });
      } else {
        text += ch;
        i++;
      }
    }
    flush();
    return out;
  };
  return parts(false, false);
}

function render(parts: Part[], values: Values, locale: string, count: number | null): string {
  return parts
    .map((part) => {
      if (part.kind === "text") return part.text;
      if (part.kind === "number")
        return count === null ? "#" : new Intl.NumberFormat(locale).format(count);
      if (part.kind === "value") {
        const v = values[part.name];
        return typeof v === "number" ? new Intl.NumberFormat(locale).format(v) : (v ?? "");
      }
      const v = values[part.name];
      if (part.how === "select")
        return render(part.branches[String(v)] ?? part.branches.other!, values, locale, count);
      const n = Number(v);
      const branch =
        part.branches[`=${n}`] ??
        part.branches[new Intl.PluralRules(locale).select(n)] ??
        part.branches.other!;
      return render(branch, values, locale, n);
    })
    .join("");
}

/** A message with its values put in, by the rules of `locale` (plural forms, digits). */
export function formatMessage(message: string, values: Values = {}, locale = "en"): string {
  return render(parseMessage(message), values, locale, null);
}

/** The string at a dotted key, or null. */
export function lookup(catalogue: Catalogue, key: string): string | null {
  let at: string | Catalogue | undefined = catalogue;
  for (const step of key.split(".")) {
    if (typeof at !== "object") return null;
    at = at[step];
  }
  return typeof at === "string" ? at : null;
}

/** Every dotted key of a catalogue. */
export function keysOf(catalogue: Catalogue, prefix = ""): string[] {
  return Object.entries(catalogue).flatMap(([k, v]) =>
    typeof v === "string" ? [`${prefix}${k}`] : keysOf(v, `${prefix}${k}.`),
  );
}

// ── The long-text test language ─────────────────────────────────────────────
const ACCENTS: Record<string, string> = {
  a: "á",
  e: "é",
  i: "í",
  o: "ö",
  u: "ü",
  c: "ç",
  n: "ñ",
  y: "ý",
  A: "Á",
  E: "É",
  I: "Í",
  O: "Ö",
  U: "Ü",
  C: "Ç",
  N: "Ñ",
  Y: "Ý",
};
const FILLER = ["one", "two", "three", "four", "five", "six", "seven"];

function serialize(parts: Part[]): string {
  return parts
    .map((part) => {
      if (part.kind === "text") return part.text;
      if (part.kind === "number") return "#";
      if (part.kind === "value") return `{${part.name}}`;
      const branches = Object.entries(part.branches)
        .map(([label, inner]) => `${label} {${serialize(inner)}}`)
        .join(" ");
      return `{${part.name}, ${part.how}, ${branches}}`;
    })
    .join("");
}

/**
 * English made about 40% longer and visibly not English, with every
 * placeholder and plural left as it was: what German or Russian will do to
 * a button, before any German exists.
 */
export function pseudoLong(message: string): string {
  const stretch = (parts: Part[]): Part[] => {
    const letters = parts.reduce(
      (n, p) => n + (p.kind === "text" ? p.text.replace(/\s/g, "").length : 0),
      0,
    );
    let pad = "";
    for (let w = 0; pad.length < Math.ceil(letters * 0.4); w++)
      pad += ` ${FILLER[w % FILLER.length]}`;
    let last = -1;
    parts.forEach((p, idx) => {
      if (p.kind === "text" && /\p{L}/u.test(p.text)) last = idx;
    });
    return parts.map((p, idx) => {
      if (p.kind === "text") {
        const accented = p.text.replace(/[aeioucnyAEIOUCNY]/g, (ch) => ACCENTS[ch] ?? ch);
        // The filler goes after the last words of the message, before its closing space or full stop.
        if (idx !== last) return { kind: "text", text: accented };
        const tail = /[\s.:!?…]*$/.exec(accented)![0];
        return {
          kind: "text",
          text: accented.slice(0, accented.length - tail.length) + pad + tail,
        };
      }
      if (p.kind === "choice")
        return {
          ...p,
          branches: Object.fromEntries(
            Object.entries(p.branches).map(([k, inner]) => [k, stretch(inner)]),
          ),
        };
      return p;
    });
  };
  return serialize(stretch(parseMessage(message)));
}

function mapCatalogue(catalogue: Catalogue, fn: (message: string) => string): Catalogue {
  return Object.fromEntries(
    Object.entries(catalogue).map(([k, v]) => [
      k,
      typeof v === "string" ? fn(v) : mapCatalogue(v, fn),
    ]),
  );
}

let long: Catalogue | null = null;
/** The catalogue of a language. One with none reads as English. */
export function catalogueFor(language: string): Catalogue {
  if (language === PSEUDO_LONG) return (long ??= mapCatalogue(ENGLISH, pseudoLong));
  return ENGLISH;
}

export type Translate = ((key: MessageKey, values?: Values) => string) & {
  /** For a key built from data (a navigation entry's id): the text, or null when the catalogue has none. */
  maybe: (key: string, values?: Values) => string | null;
};

/** The reader for one language. A key it lacks reads as English. */
export function translator(language: string): Translate {
  const catalogue = catalogueFor(language);
  // The plural rules and digits of a test language are English's.
  const locale = language.startsWith("en-X") ? "en" : language;
  const maybe = (key: string, values?: Values) => {
    const message = lookup(catalogue, key) ?? lookup(ENGLISH, key);
    return message === null ? null : formatMessage(message, values, locale);
  };
  return Object.assign((key: MessageKey, values?: Values) => maybe(key, values) ?? "", { maybe });
}
