"use client";

import { useLocale } from "next-intl";
import { SiteLocaleSwitch } from "@bitbaum/sitekit/react";
import { usePathname } from "@/i18n/navigation";
import { languages, toLocale } from "@/i18n/routing";

/**
 * The same page in another language, in the masthead: sitekit's one compact
 * "EN ▾" switch (0.12), so the name, "Beta" and "Sign in" still fit at 360px.
 * A row of codes (langkit's LanguageSwitcher) overflowed there by 21px with
 * three languages. The languages themselves (names, lang tags) are langkit's.
 * Each choice is an hreflang link to the prefixed page and opens without
 * JavaScript; the proxy remembers the choice as for any prefixed URL.
 */
export function LocaleSwitcher({ label }: { label: string }) {
  const pathname = usePathname();
  const current = toLocale(useLocale());
  return (
    <SiteLocaleSwitch
      label={label}
      locales={languages.locales.map((locale) => ({
        href: `/${locale}${pathname === "/" ? "" : pathname}`,
        label: languages.name(locale),
        hreflang: languages.html(locale).lang,
        current: locale === current,
      }))}
    />
  );
}
