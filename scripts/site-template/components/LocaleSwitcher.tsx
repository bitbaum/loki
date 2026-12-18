"use client";

import { LanguageSwitcher } from "@bitbaum/langkit/react";
import { useLocale } from "next-intl";
import { usePathname } from "@/i18n/navigation";
import { languages, toLocale } from "@/i18n/routing";

/**
 * The same page in another language: the fleet's switcher (@bitbaum/langkit),
 * one row of 44px links that works without JavaScript. Each is a plain link
 * to the prefixed page, so the proxy remembers the choice as it does for any
 * prefixed URL.
 */
export function LocaleSwitcher({ label }: { label: string }) {
  const pathname = usePathname();
  const current = toLocale(useLocale());
  return (
    <LanguageSwitcher
      languages={languages}
      current={current}
      hrefFor={(locale) => `/${locale}${pathname === "/" ? "" : pathname}`}
      label={label}
    />
  );
}
