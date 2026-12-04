/** The words on a report's Telegram card. Pure, so it is tested without a database. */

/** Links never ride on the card as live text: they are shown as text, not tappable. */
export function stripLinks(text: string): string {
  return text.replace(/https?:\/\/\S+/gi, (u) =>
    u.replace(/^https?:\/\//i, "").replace(/\./g, "·"),
  );
}

/**
 * The card's words: "📨 Francesco Tarallo · one line of what · Loki: small".
 * The sender is a handle ("visitor", "client"), never an email.
 */
export function cardWords(i: {
  projectName: string;
  excerpt: string;
  where?: string | null;
  handle: string;
  meaning: string | null;
  size: string | null;
  risk: string | null;
  people: number;
}): { title: string; body: string } {
  const what = stripLinks((i.meaning ?? i.excerpt).replace(/\s+/g, " ").trim()).slice(0, 90);
  const read = i.size
    ? ` · ${i.size === "large" ? "Large: needs a quote" : `Loki: ${i.size}`}`
    : "";
  const lines = [
    `“${stripLinks(i.excerpt).replace(/\s+/g, " ")}”`,
    `From a ${i.handle}${i.where ? ` on ${i.where}` : ""}${i.people > 1 ? ` · ${i.people} people asked` : ""}`,
    ...(i.risk ? [`Loki: ${stripLinks(i.risk)}`] : []),
  ];
  return { title: `📨 ${i.projectName} · ${what}${read}`, body: lines.join("\n") };
}
