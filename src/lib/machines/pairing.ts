/**
 * Adding a machine by a short code. The machine shows the code, its person
 * types it in Loki, reads which machine it is and says yes; the machine then
 * collects its own token, once. No key is ever copied by hand.
 *
 * The machine also holds a long secret nobody sees: the code alone never gets
 * a token, so reading a code over someone's shoulder is worth nothing.
 */
import { createHash, randomBytes, randomInt } from "node:crypto";

/** No 0/O, 1/I/L, and no vowels, so a code never spells anything. */
const LETTERS = "BCDFGHJKMNPQRSTVWXZ23456789";
const LENGTH = 8;

export const PAIRING_MS = 10 * 60_000;
/** How often the machine asks whether somebody said yes. */
export const PAIRING_POLL_SECONDS = 3;
export const PAIRING_NAME_MAX = 60;

const inFours = (code: string): string => `${code.slice(0, 4)}-${code.slice(4)}`;

export function newPairingCode(): string {
  return inFours(Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join(""));
}

/** What somebody typed, as the code is kept; null when it cannot be one. */
export function readPairingCode(typed: string): string | null {
  const plain = typed.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (plain.length !== LENGTH || [...plain].some((c) => !LETTERS.includes(c))) return null;
  return inFours(plain);
}

export const newPairingSecret = (): string => `pair_${randomBytes(32).toString("hex")}`;

/** The key a paired machine keeps. Shown once, at the yes; only its hash is stored. */
export const newMachineKey = (): string => `mk_${randomBytes(32).toString("hex")}`;
export const MACHINE_KEY_RE = /^mk_[0-9a-f]{64}$/;

/** Only hashes of the code and the secret are kept. */
export const pairingHash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

/** A machine's own word for itself, shown to a person before they say yes. */
export function pairingName(raw: string): string {
  const clean = raw
    .replace(/[^\p{L}\p{N} ._()'-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, PAIRING_NAME_MAX)
    .trim();
  return clean || "A computer";
}
