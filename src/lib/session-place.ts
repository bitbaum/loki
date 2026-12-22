/** A session's folder as a person writes it: "~/dev/loki", not the server's
 *  whole path, and without a minted name's code. Null when there is none. */
export function sessionPlace(folder: string | null | undefined): string | null {
  const path = folder?.trim();
  if (!path) return null;
  return path
    .replace(/-refresh-[0-9a-f]{32}(?=\/|$)/, "")
    .replace(/^(?:\/home\/[^/]+|\/Users\/[^/]+|\/root)(?=\/|$)/, "~");
}

/** The line under an open session's name: where it is, by what is recorded. */
export function sessionWhereLine(input: {
  tool: string | null;
  machine: string | null;
  folder: string | null | undefined;
  branch: string | null | undefined;
}): string {
  return [
    input.tool,
    input.machine,
    sessionPlace(input.folder),
    input.branch ? `branch ${input.branch}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}
