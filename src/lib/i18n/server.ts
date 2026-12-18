/**
 * The page's language on the server (redesign PRD 2.10, R3.1): one read of
 * this browser's cookie and its own list, used by the root layout for `lang`
 * and `dir` and by a server component for its words.
 *
 *   const t = await getT();
 *   t("publicChrome.signIn")
 *
 * A component drawn in the browser uses `useT()` (components/i18n/Messages)
 * instead. English is what both answer when the read fails.
 */
import { cookies, headers } from "next/headers";
import { LANGUAGE_COOKIE, pickLanguage } from "./language";
import { translator, type Translate } from "./messages";

export async function requestLanguage(): Promise<ReturnType<typeof pickLanguage>> {
  try {
    const [jar, head] = await Promise.all([cookies(), headers()]);
    return pickLanguage({
      cookie: jar.get(LANGUAGE_COOKIE)?.value,
      acceptLanguage: head.get("accept-language"),
      // The walk's test languages are never accepted in production.
      allowPseudo: process.env.NODE_ENV !== "production",
    });
  } catch {
    return pickLanguage({});
  }
}

/** The reader for the language of this request. */
export async function getT(): Promise<Translate> {
  return translator((await requestLanguage()).code);
}
