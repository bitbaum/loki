/** The words side of beginning something new; the page and the server share it. Pure. */

const FILLER = new Set(
  "a an the that which my our me i we want need build make please for of to with and by in on it some something would like".split(
    " ",
  ),
);

/** "A tool that sorts my invoices by month" → "tool sorts invoices". */
export function suggestedName(words: string): string {
  return words
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !FILLER.has(w))
    .slice(0, 3)
    .join(" ")
    .slice(0, 40);
}

/** What the AI tool is asked first. */
export function firstTask(words: string): string {
  return [
    words.trim(),
    "This is a new project and this folder is its place: it is empty. Build a first version that works, and keep it in git here. The person who asked may not write code: when it works, say in plain words what it does and how to open it.",
  ].join("\n\n");
}
