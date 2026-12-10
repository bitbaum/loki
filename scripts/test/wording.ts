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

const RULES: Array<{ id: string; says: string; pattern: RegExp }> = [
  { id: "engine", says: 'Say "AI tool", never "engine".', pattern: /\bengines?\b/i },
  { id: "provider", says: 'Say "AI tool", never "provider".', pattern: /\bproviders?\b/i },
  {
    id: "your-computer",
    says: "A machine is named by its own name, never Your computer or This computer.",
    pattern: /\b(your|this) computer\b/i,
  },
  {
    id: "the-box",
    says: 'Say "Loki Cloud", never "the box" or "Loki\'s computers".',
    pattern: /\bthe box\b|\bLoki[’']s computers\b/i,
  },
];

function files(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files(full, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(full);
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
    if (text !== null && !isImport && readable(text)) {
      for (const rule of RULES) {
        if (rule.pattern.test(text)) {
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
