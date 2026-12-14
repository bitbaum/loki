import { withFallback } from "@bitbaum/langkit";
import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import en from "../messages/en.json";
import { defaultLocale, routing } from "./routing";

/**
 * English underneath, the requested language on top (langkit's withFallback):
 * a key a translation has not reached yet falls back to the English sentence,
 * never to a raw key name. `langkit check` in `verify` keeps such gaps from
 * reaching main.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : defaultLocale;
  const messages =
    locale === defaultLocale
      ? en
      : withFallback(en, (await import(`../messages/${locale}.json`)).default);
  return { locale, messages };
});
