/**
 * The founder's env PIN gates the operator's account only (by id, lib/auth/operator.ts). Case from the live
 * site (2026-10-15): a new account was asked for a PIN it never set.
 */
import { effectivePinHash } from "@/lib/private-zone-pin";

const OP = "00000000-0000-4000-8000-0000000000aa";
const OTHER = "00000000-0000-4000-8000-0000000000bb";
const opEnv = { LOKI_OPERATOR_USER_ID: OP } as NodeJS.ProcessEnv;

let passed = 0;
function check(label: string, cond: boolean): void {
  if (!cond) throw new Error(`✗ ${label}`);
  passed++;
  console.log(`  ✓ ${label}`);
}
const env = "scrypt$env";
check(
  "a new account with no PIN has no gate",
  effectivePinHash({ id: OTHER, hash: null }, env, opEnv) === null,
);
check(
  "an account's own PIN gates it",
  effectivePinHash({ id: OTHER, hash: "scrypt$own" }, env, opEnv) === "scrypt$own",
);
check(
  "the owner with no PIN of their own keeps the env PIN",
  effectivePinHash({ id: OP, hash: null }, env, opEnv) === env,
);
check(
  "the owner's own PIN wins over the env",
  effectivePinHash({ id: OP, hash: "scrypt$own" }, env, opEnv) === "scrypt$own",
);
check("no env PIN, no gate", effectivePinHash({ id: OP, hash: " " }, undefined, opEnv) === null);
check("an unknown user has no gate", effectivePinHash(null, env, opEnv) === null);
check(
  "no operator configured: the env PIN gates nobody",
  effectivePinHash({ id: OP, hash: null }, env, {} as NodeJS.ProcessEnv) === null,
);
console.log(`\nprivate-zone-pin: ${passed} passed`);
