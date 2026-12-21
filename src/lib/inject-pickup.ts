export function injectPickupMs(env: Record<string, string | undefined> = process.env): number {
  const seconds = Number(env.LOKI_INJECT_PICKUP_SECONDS);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 5000;
}
