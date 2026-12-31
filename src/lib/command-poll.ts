/**
 * How a computer asks for its next command (GET /api/control/commands).
 *
 * A poll claims a command on the server and carries it back in the reply. A
 * reply can be lost on the way (a dropped connection, a request the computer
 * gave up on), and the claim then outlives it: the command sat claimed and
 * undelivered until its lease ran out, 90 seconds later. A screen somebody
 * asked for started a minute and a half late (31 Dec 2026).
 *
 * So a poller process names itself and says what it is handling. Whatever was
 * claimed for that process and is neither answered nor in its hands never
 * reached it, and is handed over again on its next poll. One definition of
 * the two parameters, for the computer that sends them and the route that
 * reads them.
 */

export type PollAsker = {
  /** One id per poller process, made when it starts. */
  poller: string;
  /** The commands that process is handling right now. */
  holding: string[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Far more than a poller ever holds. A longer list is cut, not refused. */
export const POLL_HOLDING_MAX = 32;

/** What the computer adds to its poll. */
export function setPollAsker(params: URLSearchParams, asker: PollAsker): void {
  params.set("poller", asker.poller);
  const holding = asker.holding.slice(0, POLL_HOLDING_MAX);
  if (holding.length > 0) params.set("holding", holding.join(","));
}

/**
 * Who is asking, read from a poll. Undefined for a computer that does not
 * say (an older Loki Desktop), which is then served as before.
 */
export function pollAskerOf(params: URLSearchParams): PollAsker | undefined {
  const poller = params.get("poller")?.trim() ?? "";
  if (!UUID.test(poller)) return undefined;
  const holding = (params.get("holding") ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter((id) => UUID.test(id))
    .slice(0, POLL_HOLDING_MAX);
  return { poller: poller.toLowerCase(), holding: [...new Set(holding)] };
}
