/** The zone this browser is in ("Europe/Zurich"), sent with a question so the
 *  answer's times are on the reader's clock. Undefined when it does not say. */
export function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}
