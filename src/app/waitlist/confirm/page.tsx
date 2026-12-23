import type { Metadata } from "next";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { WaitlistTokenAction } from "@/components/waitlist/WaitlistTokenAction";

export const metadata: Metadata = {
  title: "Confirm your address",
  robots: { index: false },
};

/** The page the emailed confirm link opens; its one button acts (never the GET). */
export default async function WaitlistConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;
  return (
    <AuthPage
      aside={
        <AuthAside
          kicker="Waitlist"
          title="Confirm your address"
          body="One click and you're on the waitlist. If the link is incomplete, open it again from the email."
        />
      }
    >
      <WaitlistTokenAction
        action="confirm"
        token={typeof token === "string" && token ? token : null}
      />
    </AuthPage>
  );
}
