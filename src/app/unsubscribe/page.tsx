import type { Metadata } from "next";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
import { StopMail } from "@/components/settings/StopMail";
import { MAIL_LISTS } from "@/config/mail-lists";
import { readUnsubscribe } from "@/lib/mail/unsubscribe";

export const metadata: Metadata = { title: "Stop these emails", robots: { index: false } };

/** The page the link in a mail's foot opens; its one button acts (never the GET). */
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  const subject = readUnsubscribe(typeof token === "string" ? token : null);
  return (
    <AuthPage>
      <StopMail
        token={subject && token ? token : null}
        what={subject ? MAIL_LISTS[subject.list].label : null}
      />
    </AuthPage>
  );
}
