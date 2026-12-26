import { backOfficeLang } from "@bitbaum/adminkit";
import { invitationPage } from "@bitbaum/adminkit/react";
import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/i18n/routing";
import { access, signedIn } from "@/lib/manage/access";
import { ROUTES } from "@/lib/routes";
import { SITE } from "@/lib/site";
import { accept } from "../actions";

// The address holds the invitation: no other site is told it.
export const metadata: Metadata = { title: "Invitation", referrer: "no-referrer" };

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ t?: string | string[] }>;
};

/** Where an invitation to run this product lands. Opening it changes nothing. */
export default async function Join({ params, searchParams }: Props) {
  const locale = toLocale((await params).locale);
  setRequestLocale(locale);
  const { t } = await searchParams;
  const token = typeof t === "string" ? t : "";
  const here = `${ROUTES.manageJoin}?t=${encodeURIComponent(token)}`;
  return invitationPage({
    product: SITE.title,
    lang: backOfficeLang(locale),
    token,
    peek: (value) => access.peek(value).catch(() => null),
    user: await signedIn(),
    homeHref: ROUTES.home,
    signInHref: `${ROUTES.signIn}?next=${encodeURIComponent(here)}`,
    accept: accept.bind(null, locale, token),
    Link,
  });
}
