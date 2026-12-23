import type { Metadata } from "next";
import { AuthPage } from "@/components/redesign/auth/AuthPage";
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
    <AuthPage>
      <WaitlistTokenAction
        action="leave"
        token={typeof token === "string" && token ? token : null}
      />
    </AuthPage>
  );
}
