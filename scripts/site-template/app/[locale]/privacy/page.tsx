import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { link, shell } from "@/components/ui";
import { Link } from "@/i18n/navigation";
import { toLocale } from "@/i18n/routing";
import { ROUTES } from "@/lib/routes";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({
    locale: toLocale((await params).locale),
    namespace: "Privacy",
  });
  return { title: t("title"), description: t("lede") };
}

const PARTS = ["visit", "account", "ai", "others", "yours"] as const;

export default async function PrivacyPage({ params }: Props) {
  setRequestLocale(toLocale((await params).locale));
  const t = await getTranslations("Privacy");
  return (
    <div className={`${shell} grid gap-8 py-10 sm:py-14`}>
      <header>
        <h1 className="font-display text-display-2 text-balance">{t("title")}</h1>
        <p className="mt-3 text-lg leading-relaxed text-fg-secondary">{t("lede")}</p>
      </header>
      {PARTS.map((part) => (
        <section key={part}>
          <h2 className="text-xl font-semibold">{t(`${part}.title`)}</h2>
          <p className="mt-2 max-w-prose leading-relaxed text-fg-secondary">{t(`${part}.body`)}</p>
        </section>
      ))}
      <Link className={`${link} justify-self-start`} href={ROUTES.account}>
        {t("accountLink")}
      </Link>
    </div>
  );
}
