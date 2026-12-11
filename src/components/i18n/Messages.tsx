"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { translator, type Translate } from "@/lib/i18n/messages";

const english = translator("en");
const MessagesContext = createContext<Translate>(english);

/**
 * Gives the page's language to every component under it (redesign PRD 2.10,
 * R3.1). The root layout sets it from the rule in lib/i18n/language. A
 * component outside any provider reads English.
 */
export function MessagesProvider({
  language,
  children,
}: {
  language: string;
  children: ReactNode;
}) {
  const t = useMemo(() => (language === "en" ? english : translator(language)), [language]);
  return <MessagesContext.Provider value={t}>{children}</MessagesContext.Provider>;
}

/** `const t = useT(); t("shell.search")`: the text of a key in the page's language. */
export function useT(): Translate {
  return useContext(MessagesContext);
}
