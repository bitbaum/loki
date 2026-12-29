"use client";

import { AccountControl } from "@bitbaum/accountkit";
import { SiteIcon, SiteMasthead, SiteTabBar } from "@bitbaum/sitekit/react";
import { useLocale, useTranslations } from "next-intl";
import { useSharedAuth } from "@/components/auth/shared";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { localeNames, locales, toLocale } from "@/i18n/routing";
import { authClient } from "@/lib/auth/client";
import { localPath, ROUTES } from "@/lib/routes";
import { SITE } from "@/lib/site";

/** Whoever is signed in, as their corner of the header shows them. */
export interface Person {
  name: string | null;
  email: string | null;
  /** Runs this product, so their menu has the way to the back office. */
  manages: boolean;
}

/**
 * What there is to do here: along the top on a desk, under the thumb on a phone.
 * Two to five places, the product's own first. Never put the sign-in, the
 * language or the pages about the product in this list: they have their place.
 */
function useDestinations() {
  const t = useTranslations("Nav");
  return [
    { path: ROUTES.home, label: t("home"), icon: <SiteIcon name="home" />, match: "exact" },
    { path: ROUTES.chat, label: t("chat"), icon: <SiteIcon name="chat" /> },
  ] as const;
}

/** The pages about the product: a panel in the header, links in the footer. */
const ABOUT = [
  { words: "roadmap", path: ROUTES.roadmap },
  { words: "changelog", path: ROUTES.changelog },
  { words: "privacy", path: ROUTES.privacy },
] as const;

/** @bitbaum/sitekit's header and phone menu, with @bitbaum/accountkit's account control. */
export function Masthead({ person }: { person: Person | null }) {
  const t = useTranslations("Nav");
  const footer = useTranslations("Footer");
  const pathname = usePathname();
  const current = toLocale(useLocale());
  return (
    <SiteMasthead
      appearance="application"
      chrome={{ name: SITE.title, tagline: t("beta"), footerNote: footer("note") }}
      menuStyle="panels"
      menuLabelFrom={480}
      sheetClose={false}
      panelLayout="cards"
      hoverOpen="switch"
      navItems={useDestinations().map(({ path, label }, at) => ({ path, label, order: at + 1 }))}
      navGroups={[
        {
          label: t("about"),
          blurb: footer("note"),
          covers: ["roadmap", "changelog", "privacy"],
          order: 9,
          items: ABOUT.map(({ words, path }) => ({
            path,
            label: footer(words),
            description: t(`page.${words}`),
          })),
        },
      ]}
      currentPath={pathname}
      navLabel={t("label")}
      menuLabel={t("open")}
      closeLabel={t("close")}
      locales={locales.map((locale) => ({
        href: localPath(pathname, locale),
        label: localeNames[locale],
        hreflang: locale,
        data: { "data-langkit-exception": `language-name-${locale}` },
        current: locale === current,
      }))}
      localesLabel={t("language")}
      localesIcon={<SiteIcon name="globe" size={18} />}
      barLocalesStyle="switch"
      barLocales="wide"
      mainId="main"
      skipLabel={t("skip")}
      Link={Link}
      brand={SITE.title}
      pinned={<Account person={person} />}
    />
  );
}

/** The signed-in corner, or the way in. */
function Account({ person }: { person: Person | null }) {
  const t = useTranslations("Nav");
  const { labels } = useSharedAuth();
  const locale = useLocale();
  const router = useRouter();
  return (
    <AccountControl
      state={person}
      signIn={{ href: localPath(ROUTES.signIn, locale), label: t("signIn") }}
      labels={{
        trigger: t("account"),
        menu: t("account"),
        signOut: labels.account.signOut,
        signingOut: t("signingOut"),
        signOutFailed: t("signOutFailed"),
      }}
      groups={[
        {
          id: "account",
          items: [
            { id: "chat", label: t("chat"), href: ROUTES.chat },
            { id: "settings", label: t("settings"), href: ROUTES.account },
            ...(person?.manages ? [{ id: "manage", label: t("manage"), href: ROUTES.manage }] : []),
          ],
        },
      ]}
      renderLink={(props) => <Link {...props} />}
      onSignOut={async () => {
        const { error } = await authClient.signOut();
        if (error) throw new Error(error.message);
        router.push(ROUTES.home);
        router.refresh();
      }}
    />
  );
}

export function TabBar() {
  const t = useTranslations("Nav");
  return (
    <SiteTabBar
      items={[...useDestinations()]}
      currentPath={usePathname()}
      Link={Link}
      label={t("label")}
    />
  );
}
