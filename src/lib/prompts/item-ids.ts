/**
 * The PRD items a prompt, a commit or a pull request names (R138.2): "R74",
 * "R137.3", "R0.1a", and ranges such as "R1–R28". Pure and client-safe.
 */

const ID = String.raw`(?:R(?:\d{5}|\d{1,3})(?:\.\d{1,3})?[a-z]?|S\d{1,2}[a-z]?)`;
const NAMED = new RegExp(
  String.raw`(?<![\w./#-])(${ID})(?:\s*(?:–|—|-|to|through)\s*(${ID}))?(?![\w/])(?!\.\w)`,
  "g",
);
/** Names of other things that look like an item. */
const NOT_AN_ITEM =
  /\b(?:cloudflare|aws|amazon|minio|bucket|storage)\W{1,3}(?:R2|S3)\b|\b(?:R2|S3)\s+(?:bucket|storage|key)/gi;
const RANGE_MAX = 60;
const ITEMS_MAX = 80;

const PLAIN = /^([RS])(\d{1,3})$/;

export function itemIdsIn(text: string | null | undefined): string[] {
  const found = new Set<string>();
  for (const m of (text ?? "").replace(NOT_AN_ITEM, " ").matchAll(NAMED)) {
    const from = PLAIN.exec(m[1]!);
    const to = m[2] ? PLAIN.exec(m[2]) : null;
    if (from && to && from[1] === to[1]) {
      const a = Number(from[2]);
      const b = Number(to[2]);
      if (b > a && b - a <= RANGE_MAX) {
        for (let n = a; n <= b; n++) found.add(`${from[1]}${n}`);
        continue;
      }
    }
    found.add(m[1]!);
    if (m[2]) found.add(m[2]);
  }
  return [...found].slice(0, ITEMS_MAX);
}

/** What a person typed into "PRD items": the same IDs, or null when it names something else. */
export function parseItemList(text: string): string[] | null {
  const words = text.split(/[\s,;]+/).filter(Boolean);
  const whole = new RegExp(`^${ID}$`);
  return words.every((w) => whole.test(w)) ? [...new Set(words)].slice(0, ITEMS_MAX) : null;
}

/** Whether a link to `linked` counts for `item`: R137.3 is part of R137. */
export function coversItem(linked: string, item: string): boolean {
  return linked === item || linked.startsWith(`${item}.`);
}
