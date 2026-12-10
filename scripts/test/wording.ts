// The wording rules of the redesign (PRD 2.2), as a count that can only go
// down. A phrase the PRD rules out is counted in every string a person can
// read (string literals, templates and JSX text of two words or more; code
// identifiers and comments may keep the old words). The count per phrase is
// pinned in scripts/test/fixtures/wording-baseline.json: a new use fails the
// test, and removing one fails it until the baseline is lowered, so the
// number never drifts up again.
//
// This is the ratchet, not the wording pass: the baseline is what is still
// wrong.
// Run: npx tsx scripts/test/wording.ts   (WORDING_LIST=1 prints every use)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * What counts, per phrase. The PRD rules out a word in a sense, not a
 * sequence of letters, so each rule says which uses are the ruled-out sense:
 *
 *   - "engine" and "provider" for an AI tool. A search engine is a search
 *     engine.
 *   - "Your computer" or "This computer" as the NAME of a machine: the whole
 *     label ("This computer", "This computer online"), or written as a name
 *     inside a sentence ("on This computer"). "Open Loki Desktop on your
 *     computer" names no machine and stays.
 *   - "the box" for Loki Cloud.
 */
const RULES: Array<{ id: string; says: string; counts: (text: string) => boolean }> = [
  {
    id: "engine",
    says: 'Say "AI tool", never "engine".',
    counts: (t) => /\bengines?\b/i.test(t.replace(/\bsearch engines?\b/gi, "")),
  },
  {
    id: "provider",
    says: 'Say "AI tool", never "provider".',
    counts: (t) => /\bproviders?\b/i.test(t),
  },
  {
    id: "your-computer",
    says: "A machine is named by its own name, never Your computer or This computer.",
    counts: (t) => {
      const text = t.trim().replace(/\s+/g, " ");
      // The whole string is the label, alone or with a state word.
      // Capitalised: a lowercase "this computer" is a piece of a sentence.
      if (
        /^(Your|This) computer(?:[ ,·(+-]+[\w ()+]{0,24})?$/.test(text) &&
        text.split(" ").length <= 5
      )
        return true;
      if (/^(cloud|loki cloud) (\+|and|or) (your|this) computer\b/i.test(text)) return true;
      // Written as a name inside a sentence: capitalised where no sentence starts.
      return /[a-z,→:] (This|Your) computer\b/.test(text);
    },
  },
  {
    id: "the-box",
    says: 'Say "Loki Cloud", never "the box" or "Loki\'s computers".',
    counts: (t) => /\bthe box\b|\bLoki[’']s (own )?computers?\b/i.test(t),
  },
];

/**
 * Files where a phrase is used in a sense the rules do not rule out, each
 * with the reason. Everything else in the file is still checked.
 */
const ALLOWED: Record<string, { rule: string; why: string }[]> = {
  "src/config/open-source-starters.ts": [
    {
      rule: "engine",
      why: "Substrata describes itself as a research site and engine. That is its own word for what it is, not a name for an AI tool.",
    },
  ],
  "src/config/prompt-library.ts": [
    {
      rule: "provider",
      why: "A privacy audit prompt lists third-party services (an email provider). No AI tool is meant.",
    },
  ],
  "src/config/compare.ts": [
    {
      rule: "your-computer",
      why: "The public comparison says where OTHER products run (\"Your computer, or Anthropic's cloud\"). It names no machine of Loki's.",
    },
  ],
};

/** Not read by a person: a log line's tag, a query fragment. */
function machineText(text: string): boolean {
  const t = text.trim();
  return /^\[[\w-]+\]/.test(t) || /->>?'/.test(t);
}

function files(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files(full, out);
    // A generated file is another repository's text, checked where it is written.
    else if (/\.tsx?$/.test(entry.name) && !/\.(d|generated)\.ts$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** A string a person may read: two words or more, not a path, a class list or a query. */
function readable(text: string): boolean {
  const t = text.trim();
  if (!/\S\s+\S/.test(t)) return false;
  if (/^(ui-|flex|grid|SELECT|INSERT|UPDATE|DELETE|WITH)\b/.test(t)) return false;
  return /[A-Za-z]{3,}/.test(t);
}

/** A two-word string that is exactly a machine label is read by a person too. */
const isLabel = (text: string) => /^(Your|This) computer$/.test(text.trim());

const counts: Record<string, number> = Object.fromEntries(RULES.map((r) => [r.id, 0]));
const uses: string[] = [];
for (const file of files("src")) {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const visit = (node: ts.Node) => {
    const text =
      ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)
        ? node.text
        : ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)
          ? node.text
          : ts.isJsxText(node)
            ? node.text
            : null;
    // An import path or a `typeof x === "…"` is not something a person reads.
    const isImport =
      node.parent && (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent));
    if (text !== null && !isImport && !machineText(text) && (readable(text) || isLabel(text))) {
      for (const rule of RULES) {
        if (ALLOWED[file]?.some((a) => a.rule === rule.id)) continue;
        if (rule.counts(text)) {
          counts[rule.id] += 1;
          const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          uses.push(
            `${rule.id}\t${file}:${line}\t${text.trim().replace(/\s+/g, " ").slice(0, 90)}`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
}

if (process.env.WORDING_LIST) console.log(uses.sort().join("\n"));

const baselinePath = "scripts/test/fixtures/wording-baseline.json";
if (process.env.WORDING_WRITE_BASELINE) {
  fs.writeFileSync(baselinePath, `${JSON.stringify(counts, null, 2)}\n`);
}
const baseline = JSON.parse(fs.readFileSync(baselinePath, "utf8")) as Record<string, number>;
for (const rule of RULES) {
  const now = counts[rule.id];
  const was = baseline[rule.id];
  assert.ok(
    now <= was,
    `${rule.says} ${now - was} new use(s) of it (${now}, the baseline is ${was}). List them: WORDING_LIST=1 npx tsx scripts/test/wording.ts | grep '^${rule.id}'`,
  );
  assert.equal(
    now,
    was,
    `${rule.id}: ${was - now} fewer than the baseline. Lower it to ${now} in ${baselinePath} so the count cannot come back.`,
  );
}

console.log(`wording: ok (${RULES.map((r) => `${r.id} ${counts[r.id]}`).join(", ")} still to fix)`);
