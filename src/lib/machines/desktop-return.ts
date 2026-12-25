/** The way back from the browser to the Loki Desktop on the same computer. Safe in a page: no secrets are made here. */

/** What Loki Desktop put in the address it opened. */
export type ConnectAsk = { port: number; state: string; challenge: string; name: string };

export const DESKTOP_RETURN_PATH = "/added";

/** Where the browser takes the grant: this computer, never another address. */
export const returnAddress = (ask: Pick<ConnectAsk, "port" | "state">, grant: string): string =>
  `http://127.0.0.1:${ask.port}${DESKTOP_RETURN_PATH}?${new URLSearchParams({ state: ask.state, grant })}`;
