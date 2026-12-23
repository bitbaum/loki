/** What a commit says it was for: its trailers, else the items its subject names (R138.3). Pure. */
import { itemIdsIn } from "./item-ids";

export function commitItems(prdTrailer: string | null | undefined, subject: string): string[] {
  const named = itemIdsIn(prdTrailer);
  if (named.length) return named;
  // "feat(r137,r92): …", "[R85] …"
  const scope = /^\w+\(([^)]*)\)/.exec(subject)?.[1] ?? "";
  return itemIdsIn(`${scope.toUpperCase().replace(/,/g, " ")} ${subject}`);
}

/** The prompt a commit names, or null: `Prompt: 1a2b3c4d`, with or without words after it. */
export function commitPromptRef(trailer: string | null | undefined): string | null {
  return /^\s*([0-9a-f]{8})(?=[\s,;:(]|$)/i.exec(trailer ?? "")?.[1]?.toLowerCase() ?? null;
}
