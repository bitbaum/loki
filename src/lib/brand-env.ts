// Brand-prefixed env-var resolver. Reads APP_<KEY> first, then LOKI_<KEY>
// (current slug). The old COCKPIT_<KEY> names were dropped on 2026-12-14 after
// the box's env files, units and processes and the laptop's were checked: none
// set one.
//
// Mirror of scripts/_brand.sh:_brand_env so shell + TS resolve identically.
export function envAlias(key: string, fallback = ""): string {
  return process.env[`APP_${key}`] ?? process.env[`LOKI_${key}`] ?? fallback;
}

/** Auth.js session cookie value for smoke / dogfood scripts. */
export function smokeSessionToken(): string {
  return envAlias("SESSION_TOKEN");
}

// Boolean form — "1" means true, anything else is false.
export function envAliasBool(key: string): boolean {
  return envAlias(key) === "1";
}
