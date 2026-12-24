/**
 * One line a person can read, out of text an agent or a machine wrote. Folder
 * paths, session and run ids, commit hashes, setting names and links mean nothing
 * on a phone, and taking only the id out left its frame behind: "Fixed in commit
 * ." or "(run )". So the words that only introduced it go with it.
 *
 * The one cleaner for Activity, the Inbox and work in flight (R141). Display only:
 * what is sent to an agent, and what a person approves, is never changed.
 *
 * Pure and client-safe.
 */

/** Stands where something was taken out, until the words around it are settled. */
const GONE = "\u0001";

const TAKEN_OUT: readonly RegExp[] = [
  // Links.
  /https?:\/\/[^\s)]*[^\s).,;:!?]/g,
  // Ids: a session's, a run's, a commit's.
  /\bsession_[A-Za-z0-9]+\b/g,
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
  /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/gi,
  // Files: from the root or home, or a source file inside the project.
  /(?<![\w/])(?:~|\.{1,2})?(?:\/[\w.@-]*[\w@-]){2,}\/?/g,
  /(?<![\w/.-])(?:[\w.@-]+\/)+[\w@.-]+\.(?:tsx?|jsx?|mjs|cjs|py|md|json|css|sql|sh|ya?ml)\b/g,
];

/** "Read ~/briefs/shop-v2-brief.md and follow it fully": the file is the task. */
const READ_BRIEF = /^Read (?:the )?`?(?:[^\s`]*\/)?([\w-]+)\.md`?,? and (?:follow|do|carry)\b/i;

/** What a prompt that only points at a written brief is about; null for any other. */
export function briefTitle(text: string): string | null {
  const file = READ_BRIEF.exec(text.trim())?.[1];
  const words = file
    ?.replace(/[_-]+/g, " ")
    .replace(/\b(?:brief|prompt|task)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  return words ? words[0]!.toUpperCase() + words.slice(1) : null;
}

/** "loki~1a2b3c4d" is another session of loki: the mark is Loki's own. */
const LANE = /\b([\w.-]+)~[0-9a-z]{4,12}\b/gi;
const SETTING = /\b(?:(?:[Tt]he|[Aa]n?) )?[A-Z][A-Z0-9]*_[A-Z0-9_]+\b/g;
/** Words that only introduce what was taken out: "in commit", "see run id:". */
const FRAME = new RegExp(
  `(?:\\b(?:in|on|at|from|by|with|see|under|via) )?(?:\\b(?:the|a|an) )?` +
    `(?:\\b(?:commit|run|build|branch|session|job|file|folder|path|sha|id)s?:? ?){1,2}${GONE}`,
  "gi",
);
const LONE = new RegExp(`(?:\\b(?:in|on|at|from|by|see|under|via) )?${GONE}`, "gi");

export function plainText(text: string): string {
  let line = text.replace(LANE, "$1");
  for (const pattern of TAKEN_OUT) line = line.replace(pattern, GONE);
  return (
    line
      .replace(SETTING, (m) => (/^(?:The|An?) /.test(m) ? "A setting" : "a setting"))
      .replace(/[ \t]{2,}/g, " ")
      .replace(FRAME, "")
      .replace(LONE, "")
      // Brackets and quotes that hold nothing now.
      .replace(/[([]\s*[,;:·—–-]*\s*[)\]]/g, "")
      .replace(/``|“”|""/g, "")
      .replace(/[ \t]+([,.;:!?…)])/g, "$1")
      .replace(/([([])[ \t]+/g, "$1")
      .replace(/([,;:])(?:\s*[,;:])+/g, "$1")
      .replace(/[\s:;,·—–-]+$/g, "")
      .replace(/^[\s:;,.·—–]+/g, "")
      .replace(/[ \t]{2,}/g, " ")
      .trim()
  );
}
