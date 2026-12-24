/**
 * The time zone of the person one answer is for.
 *
 * Every record an answer rests on carries a time, and they are put into words
 * in a dozen places a long way from the question. The zone travels with the
 * turn, so none of them can print the server's clock: answers said "03:20 UTC"
 * to somebody whose phone said 04:20.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { DEFAULT_TIMEZONE } from "@/lib/constants";

const zone = new AsyncLocalStorage<string>();

export function inViewerZone<T>(timeZone: string, run: () => Promise<T>): Promise<T> {
  return zone.run(timeZone, run);
}

export function viewerZone(): string {
  return zone.getStore() ?? DEFAULT_TIMEZONE;
}
