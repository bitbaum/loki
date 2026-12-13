/**
 * The link a private site's owner sends: it opens the site without typing,
 * because the code rides in the fragment, which browsers never send to a
 * server (the gate's script reads it). No Node imports: the Overview's Share
 * button runs this in the browser (lib/previews/code-request re-exports it).
 */

/** The site's address that opens it with the code already filled in. */
export function openWithCodeUrl(siteUrl: string, code: string): string {
  const base = siteUrl.split("#")[0];
  return `${base}#code=${encodeURIComponent(code)}`;
}

/** The message the owner sends a friend: the link that opens it, and the code. */
export function shareMessage(input: {
  name: string;
  siteUrl: string;
  code: string | null;
}): string {
  const link = input.code ? openWithCodeUrl(input.siteUrl, input.code) : input.siteUrl;
  return [
    `Here is ${input.name}: ${link}`,
    input.code ? `If it asks for a code, it is: ${input.code}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}
