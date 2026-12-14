/**
 * The visible text written into a component file (redesign PRD 2.10,
 * acceptance: "a test fails when a component contains hard-coded visible
 * text"): JSX text with a word in it, and a string given to an attribute a
 * person reads or hears (aria-label, title, placeholder, alt, label).
 *
 * It reads the syntax tree, so a class name, a key, a URL or a comment is
 * never counted. A string built in an expression ({cond ? "a" : "b"}) is
 * counted where it sits directly in JSX or in one of those attributes.
 */
import ts from "typescript";

export type VisibleText = { line: number; text: string; where: "text" | string };

const READ_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt", "label"]);
const WORD = /\p{L}{2,}/u;

export function visibleText(file: string, source: string): VisibleText[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: VisibleText[] = [];
  const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const add = (node: ts.Node, text: string, where: string) => {
    const clean = text.replace(/\s+/g, " ").trim();
    if (WORD.test(clean)) found.push({ line: lineOf(node), text: clean, where });
  };
  /** Strings an expression can come out as: "a", `a`, c ? "a" : "b", x && "a", x ?? "a". */
  const strings = (node: ts.Expression, where: string) => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      add(node, node.text, where);
    else if (ts.isTemplateExpression(node))
      add(
        node,
        [node.head.text, ...node.templateSpans.map((s) => s.literal.text)].join(" "),
        where,
      );
    else if (ts.isConditionalExpression(node)) {
      strings(node.whenTrue, where);
      strings(node.whenFalse, where);
    } else if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind;
      if (
        op === ts.SyntaxKind.AmpersandAmpersandToken ||
        op === ts.SyntaxKind.BarBarToken ||
        op === ts.SyntaxKind.QuestionQuestionToken
      )
        strings(node.right, where);
    } else if (ts.isParenthesizedExpression(node)) strings(node.expression, where);
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) add(node, node.text, "text");
    else if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent))
      strings(node.expression, "text");
    else if (
      ts.isJsxAttribute(node) &&
      READ_ATTRIBUTES.has(node.name.getText(sf)) &&
      node.initializer
    ) {
      const where = node.name.getText(sf);
      if (ts.isStringLiteral(node.initializer)) add(node.initializer, node.initializer.text, where);
      else if (ts.isJsxExpression(node.initializer) && node.initializer.expression)
        strings(node.initializer.expression, where);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}
