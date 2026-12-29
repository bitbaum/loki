import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, routing } from "./routing";

/**
 * Load the selected locale's own catalog. The Langkit check in verify rejects
 * missing keys before deployment, so a missing translation cannot quietly
 * turn into an English sentence on another language's page.
 */
export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : defaultLocale;
  const messages = (await import(`../messages/${locale}.json`)).default;
  return { locale, messages };
});
