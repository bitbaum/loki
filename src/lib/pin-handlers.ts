/**
 * The logic of the four routes that check a PIN, with what they touch handed
 * in (`getHash`, `verify`, `allow`, `audit`, `save`) so each runs in a test
 * without a session, a cookie jar or a database:
 *
 *   POST   /api/auth/pin         handlePinVerify    unlock the private zone
 *   POST   /api/shell/unlock     handleShellUnlock  unlock the shell
 *   POST   /api/auth/pin/setup   handlePinSetup     set or change the PIN
 *   DELETE /api/auth/pin/setup   handlePinDisable   switch the PIN off
 *
 * Every check goes through one step (`checkPin`): the shared attempt guard
 * first (lib/pin-attempts.ts), and only then the comparison. Over the limit is
 * a 429 with nothing compared and a `denied` row on the audit trail; a wrong
 * PIN is an `unlock-failed` row. `detail.at` says which door.
 *
 * The routes stay thin: who is asking, the request body, the cookie.
 */
import type { ShellAuditInput } from "@/db/queries/shell-audit-events";
import { PIN_MAX_DIGITS, PIN_MIN_LENGTH } from "@/lib/constants/auth";

export type PinDoor = "unlock" | "pin" | "pin-setup" | "pin-disable";

export type PinOrigin = { ip?: string | null; userAgent?: string | null };

export type PinCheckDeps = {
  /** The hash of the PIN in effect for the account, wherever it is kept (its
   *  own column, or the owner account's PIN from the environment:
   *  `getEffectivePinHash`); null when it has none. */
  getHash: (userId: string) => Promise<string | null>;
  verify: (pin: string, hash: string) => Promise<boolean>;
  /** The shared attempt guard: false = over a limit. */
  allow: (userId: string) => boolean;
  audit: (input: ShellAuditInput) => Promise<void>;
};

export type PinSaveDeps = PinCheckDeps & {
  hash: (pin: string) => Promise<string>;
  /** Store the new hash; null switches the PIN off. */
  save: (userId: string, hash: string | null) => Promise<void>;
};

export type PinResult = {
  status: number;
  json: Record<string, unknown>;
  /** True when the PIN was checked and matched: the route sets its cookie. */
  verified?: true;
};

const TOO_MANY = "Too many PIN attempts. Try again later.";

/** No PIN set: nothing to check against, so nothing opens (Skif SRM-8). The
 *  same code and words as lib/private-zone.ts pinSetupRequiredResponse. */
const setupRequired = (): PinResult => ({
  status: 403,
  json: {
    ok: false,
    code: "pin-setup-required",
    error: "Set a PIN first: the private zone opens with it.",
  },
});

/** A new PIN: digits only, PIN_MIN_LENGTH to PIN_MAX_DIGITS of them. */
export function validateNewPin(
  value: unknown,
): { ok: true; pin: string } | { ok: false; error: string } {
  const pin = String(value ?? "").trim();
  if (!pin) return { ok: false, error: "PIN required" };
  if (!/^\d+$/.test(pin)) return { ok: false, error: "PIN must be digits only" };
  if (pin.length < PIN_MIN_LENGTH || pin.length > PIN_MAX_DIGITS) {
    return { ok: false, error: `PIN must be ${PIN_MIN_LENGTH}–${PIN_MAX_DIGITS} digits` };
  }
  return { ok: true, pin };
}

/** The one place a PIN is compared: the guard, then the comparison. */
async function checkPin(args: {
  userId: string;
  pin: string;
  hash: string | null;
  at: PinDoor;
  origin: PinOrigin;
  deps: PinCheckDeps;
}): Promise<"ok" | "wrong" | "limited"> {
  const { userId, pin, hash, at, origin, deps } = args;
  if (!deps.allow(userId)) {
    await deps.audit({
      userId,
      event: "denied",
      ...origin,
      detail: { code: "rate-limited", at },
    });
    return "limited";
  }
  const valid = hash ? await deps.verify(pin, hash) : false;
  if (!valid) {
    await deps.audit({ userId, event: "unlock-failed", ...origin, detail: { at } });
    return "wrong";
  }
  return "ok";
}

const limited = (): PinResult => ({ status: 429, json: { ok: false, error: TOO_MANY } });

function bodyField(body: unknown, key: string): string {
  const value = (body as Record<string, unknown> | null | undefined)?.[key];
  return String(value ?? "").trim();
}

/** POST /api/shell/unlock, after the caller is known to be the operator. */
export async function handleShellUnlock(args: {
  userId: string;
  pin: string;
  origin: PinOrigin;
  deps: PinCheckDeps;
}): Promise<PinResult> {
  const { userId, pin, origin, deps } = args;
  const hash = await deps.getHash(userId);
  if (!hash) return setupRequired();
  const outcome = await checkPin({ userId, pin, hash, at: "unlock", origin, deps });
  if (outcome === "limited") return limited();
  if (outcome === "wrong") return { status: 401, json: { ok: false, error: "Incorrect PIN" } };
  await deps.audit({ userId, event: "unlock", ...origin });
  return { status: 200, json: { ok: true }, verified: true };
}

/** POST /api/auth/pin. In all of these, `body` is undefined when the request
 *  carried no readable JSON. */
export async function handlePinVerify(args: {
  userId: string;
  body: unknown;
  origin: PinOrigin;
  deps: PinCheckDeps;
}): Promise<PinResult> {
  const { userId, body, origin, deps } = args;
  const hash = await deps.getHash(userId);
  if (!hash) return setupRequired();
  if (body === undefined) return { status: 400, json: { ok: false, error: "Invalid request" } };
  const pin = bodyField(body, "pin");
  if (!pin) return { status: 400, json: { ok: false, error: "PIN required" } };
  const outcome = await checkPin({ userId, pin, hash, at: "pin", origin, deps });
  if (outcome === "limited") return limited();
  if (outcome === "wrong") return { status: 401, json: { ok: false, error: "Incorrect PIN" } };
  return { status: 200, json: { ok: true }, verified: true };
}

/**
 * POST /api/auth/pin/setup {newPin, currentPin?}. With no PIN set yet,
 * `currentPin` is not needed and nothing is compared. With one set, it must
 * match before the new one takes effect.
 */
export async function handlePinSetup(args: {
  userId: string;
  body: unknown;
  origin: PinOrigin;
  deps: PinSaveDeps;
}): Promise<PinResult> {
  const { userId, body, origin, deps } = args;
  if (body === undefined) return { status: 400, json: { ok: false, error: "Invalid request" } };
  const next = validateNewPin((body as Record<string, unknown> | null)?.newPin);
  if (!next.ok) return { status: 400, json: { ok: false, error: next.error } };

  const existing = await deps.getHash(userId);
  if (existing) {
    const currentPin = bodyField(body, "currentPin");
    if (!currentPin) {
      return { status: 400, json: { ok: false, error: "Current PIN required" } };
    }
    const outcome = await checkPin({
      userId,
      pin: currentPin,
      hash: existing,
      at: "pin-setup",
      origin,
      deps,
    });
    if (outcome === "limited") return limited();
    if (outcome === "wrong") {
      return { status: 401, json: { ok: false, error: "Current PIN is incorrect" } };
    }
  }

  await deps.save(userId, await deps.hash(next.pin));
  // The person just proved the PIN (chose it, or knew the old one): the route
  // opens the zone, so setting a PIN is one step, not two.
  return { status: 200, json: { ok: true }, verified: true };
}

/** DELETE /api/auth/pin/setup {currentPin}: switching the PIN off needs it. */
export async function handlePinDisable(args: {
  userId: string;
  body: unknown;
  origin: PinOrigin;
  deps: PinSaveDeps;
}): Promise<PinResult> {
  const { userId, body, origin, deps } = args;
  const existing = await deps.getHash(userId);
  if (!existing) return { status: 200, json: { ok: true, alreadyDisabled: true } };
  if (body === undefined) return { status: 400, json: { ok: false, error: "Invalid request" } };
  const currentPin = bodyField(body, "currentPin");
  if (!currentPin) return { status: 400, json: { ok: false, error: "Current PIN required" } };
  const outcome = await checkPin({
    userId,
    pin: currentPin,
    hash: existing,
    at: "pin-disable",
    origin,
    deps,
  });
  if (outcome === "limited") return limited();
  if (outcome === "wrong") {
    return { status: 401, json: { ok: false, error: "Current PIN is incorrect" } };
  }
  await deps.save(userId, null);
  return { status: 200, json: { ok: true } };
}
