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

export function isFileMetadata(text: string): boolean {
  return FILE_METADATA.test(text);
}

/**
 * The text without its metadata lines and without any sentence that names a
 * setting; null when nothing is left. Whole sentences go, never just the name:
 * "aborts on a missing ___" is not something a reader can use.
 */
export function publicText(text: string | null | undefined): string | null {
  const kept = (text ?? "")
    .split("\n")
    .filter((line) => !isFileMetadata(line))
    .map((line) =>
      ENV_NAME.test(line)
        ? line
            .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])/)
            .filter((sentence) => !ENV_NAME.test(sentence))
            .join(" ")
        : line,
    )
    .join("\n")
    .trim();
  return kept || null;
}
