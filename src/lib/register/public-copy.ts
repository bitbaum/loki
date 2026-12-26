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

/** An environment-variable-style name: UPPER_SNAKE, or a family of them (HEIDI_PLUS_*, *_TOKEN). */
const ENV_NAME =
  /(?<![A-Za-z0-9])(?:[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*_\*|(?:[A-Z][A-Z0-9]*|\*)(?:_[A-Z0-9]+)+(?![A-Za-z0-9]))/;

/**
 * A file or folder in the repository: "lib/domain/x.ts", "src/lib/money/",
 * "path-steps.tsx". Not a web address ("https://…/prompt.md", "/packages/"),
 * and not two names with a slash between them ("Node.js/Next.js").
 */
const REPO_PATH =
  /(?<![\w./-])(?:(?:(?:\.{1,3}|…|\.?[\w@*()[\]{}-]+)\/)+[\w.*()[\]{}-]*\.(?:[cm]?[jt]sx?|json|mdx?|sh|sql|css|html|ya?ml|toml|py|lean|conf|mp4|png|svg|jpe?g|webp)\b|(?:src|lib|scripts)\/\w|[\w.*-]+\.(?:tsx?|[cm]js|sh|sql)\b)/;

/** Where something runs: a path on the server, an env file, an address inside it. */
const SERVER_DETAIL =
  /(?<![\w.])\/(?:opt|etc|home|root|var|srv|usr|run|mnt|tmp)\/|(?<!\w)\.env\b|\b(?:\d{1,3}\.){3}\d{1,3}\b|\blocalhost\b/i;

const isInternal = (text: string) =>
  ENV_NAME.test(text) || SERVER_DETAIL.test(text) || REPO_PATH.test(text);

/** Where a sentence ends: before a capital, or before a file path standing alone. */
const SENTENCE = /(?<=[.!?])\s+(?=[A-Z0-9"“«(]|[\w.@-]+\/)/;

/** "The path is drawn (lessons/path-steps.tsx)." reads whole without its brackets. */
const withoutInternalAsides = (line: string) =>
  line.replace(/\s*\((?:[^()]|\([^()]*\))*\)/g, (aside) => (isInternal(aside) ? "" : aside));

/**
 * The one gate for free text on a public fleet surface: the text without its
 * metadata lines and without anything that names a setting, a server path, a
 * file in the repository or an internal address; null when nothing is left. A
 * name in brackets goes with its brackets; otherwise the whole sentence goes,
 * never just the name: "aborts on a missing ___" is no use to a reader.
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
        ? withoutInternalAsides(line)
            .split(SENTENCE)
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
