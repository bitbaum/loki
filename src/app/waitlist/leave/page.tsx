import type { Metadata } from "next";
import { AuthAside, AuthPage } from "@/components/redesign/auth/AuthPage";
import { WaitlistTokenAction } from "@/components/waitlist/WaitlistTokenAction";

export const metadata: Metadata = {
  title: "Delete your address",
  robots: { index: false },
};

/** The page the emailed delete link opens; its one button acts (never the GET). */
export default async function WaitlistLeavePage({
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
          title="Delete your address"
          body="This removes your email from the waitlist. If the link is incomplete, open it again from the email."
        />
      }
    >
      <WaitlistTokenAction
        action="leave"
        token={typeof token === "string" && token ? token : null}
      />
    </AuthPage>
  );
}
