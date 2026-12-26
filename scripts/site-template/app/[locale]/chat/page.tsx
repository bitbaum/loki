import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Chat } from "@/components/chat/Chat";
import { toLocale } from "@/i18n/routing";
import { SITE } from "@/lib/site";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const t = await getTranslations({
    locale: toLocale((await params).locale),
    namespace: "Chat",
  });
  return { title: t("title"), description: t("lede", { site: SITE.title }) };
}

export default async function ChatPage({ params }: Props) {
  setRequestLocale(toLocale((await params).locale));
  const t = await getTranslations("Chat");
  return (
    <div className="fills-screen">
      <h1 className="sr-only">{t("title")}</h1>
      <Chat />
    </div>
  );
}
