/**
 * Whether a database address is a scratch database: on this machine, and
 * named so. Fixture accounts and anything else that writes made-up people
 * checks this first (redesign PRD 5.3, R4.1), so a production address is
 * refused however the script was started.
 */
export function isScratchDatabase(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (!/^postgres(ql)?:$/.test(parsed.protocol)) return false;
  const local = ["127.0.0.1", "localhost", "::1", "[::1]"].includes(parsed.hostname);
  const name = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  return local && /scratch/i.test(name);
}
