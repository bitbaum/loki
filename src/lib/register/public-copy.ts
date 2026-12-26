/**
 * What the fleet pages may print of text somebody wrote for another reader.
 *
 * A README opening, a stored description and a changelog line are all written
 * next to the code, and some of them are notes to the next engineer. On
 * 2026-12-26 /fleet printed Diplodoctor's file header as its description
 * ("created_date: … last_modified_summary: DIPLODOCTOR_MODEL may only …"), and
 * profile changelogs named the settings a deploy reads.
 *
 * Pure. scripts/test/fleet-public-copy.ts renders both pages against it.
 */

/** File-header bookkeeping: `created_date:`, `last_modified_*:`, "Last modified: …". */
const FILE_METADATA = /\b(?:created_date|last_modified\w*)\b|^\s*last modified\s*:/im;

/** An environment-variable-style name: UPPER_SNAKE, at least one underscore. */
const ENV_NAME = /\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/;

/** Where something runs: a path on the server, an env file, an address inside it. */
const SERVER_DETAIL =
  /(?<![\w.])\/(?:opt|etc|home|root|var|srv|usr|run|mnt|tmp)\/|(?<!\w)\.env\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|\blocalhost\b/i;

const isInternal = (text: string) => ENV_NAME.test(text) || SERVER_DETAIL.test(text);

/**
 * The one gate for free text on a public fleet surface: the text without its
 * metadata lines and without any sentence that names a setting, a server path
 * or an internal address; null when nothing is left. Whole sentences go, never
 * just the name: "aborts on a missing ___" is not something a reader can use.
 *
 * It is the second lock, not the first. Which FIELDS are public at all is
 * decided by publicFleetMap (public-map.ts); a brief or an operator's log is
 * never made public by passing it through here.
 */
export function publicText(text: string | null | undefined): string | null {
  const kept = (text ?? "")
    .split("\n")
    .filter((line) => !FILE_METADATA.test(line))
    .map((line) =>
      isInternal(line)
        ? line
            .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
            .filter((sentence) => !isInternal(sentence))
            .join(" ")
        : line,
    )
    .join("\n")
    .trim();
  return kept || null;
}

/** An https address with a public host name, or null. */
export function publicUrl(url: string | null | undefined): string | null {
  if (!url || !URL.canParse(url)) return null;
  const { protocol, hostname } = new URL(url);
  return protocol === "https:" && /\.[a-z]{2,}$/i.test(hostname) ? url : null;
}
